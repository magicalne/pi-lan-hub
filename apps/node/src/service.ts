import { existsSync } from "node:fs";
import {
	type BrowserWsMessage,
	type CommandRecord,
	type CommandResultPayload,
	type ProjectBrowseResponse,
	type ProjectEntryResponse,
	type ProjectLaunchResponse,
	type SessionDetail,
	type SessionHarness,
	type SessionHelpers,
	type SessionRecord,
	type ThinkingLevel,
	createEnvelope,
} from "@pi-lan-hub/protocol";
import {
	type AppState,
	type NodeConfig,
	applySessionEvent,
	applySessionSnapshot,
	createEmptyState,
	nodeConfigPath,
	projectBrowserState,
	projectNameFromCwd,
	readNodeConfigFile,
	removeSession as removeSessionFromState,
	selectProjectSummaries,
	selectSessionTabs,
	upsertCommand,
	upsertDevice,
	upsertSession,
} from "@pi-lan-hub/shared";
import type { WebSocket } from "ws";
import { BadRequestError, ConflictError, NotFoundError } from "./errors.ts";
import { type SessionHarnessProfile, resolveNodeHarnesses } from "./harnesses.ts";
import { nativePiCommandForName, parseNativePiCommand } from "./native-commands.ts";
import {
	createProjectDirectory,
	listWorkspaceDirectories,
	pathIsWithinWorkspace,
	resolveCreateProjectPath,
	resolveExistingProjectPath,
	resolveWorkspaceBrowse,
	resolveWorkspaceRoot,
} from "./project-entry.ts";
import { type AttachedSessionController, createRpcSessionController } from "./rpc-controller.ts";
import { listHarnessSessions, openSessionSnapshot, sessionInstanceIdForFile } from "./session-catalog.ts";

export type NodeServiceDependencies = {
	createSessionController?: typeof createRpcSessionController;
	readGitBranch?: (cwd: string) => Promise<string | undefined>;
};

const AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";
const GIT_BRANCH_TTL_MS = 5_000;

type AttachedControllerContext = {
	cwd: string;
	projectName: string;
	harness: SessionHarness;
	createdAt: number;
};

function sendWs(ws: WebSocket, payload: unknown): void {
	if (ws.readyState === 1) {
		ws.send(JSON.stringify(payload));
	}
}

function runtimeHostName(fallback: string): string {
	return process.env.HOSTNAME ?? process.env.USER ?? fallback;
}

function runtimeVersion(): string {
	const bunVersion = (globalThis as { Bun?: { version?: string } }).Bun?.version ?? process.versions.bun;
	return bunVersion ? `bun-${bunVersion}` : process.version;
}

function sameSessionRecord(a: SessionRecord | undefined, b: SessionRecord): boolean {
	if (!a) return false;
	return JSON.stringify(a) === JSON.stringify(b);
}

async function defaultReadGitBranch(cwd: string): Promise<string | undefined> {
	const proc = Bun.spawn(["git", "-C", cwd, "rev-parse", "--abbrev-ref", "HEAD"], {
		stdout: "pipe",
		stderr: "ignore",
	});
	const text = await new Response(proc.stdout).text();
	const code = await proc.exited;
	if (code !== 0) return undefined;
	const branch = text.trim();
	return branch && branch !== "HEAD" ? branch : undefined;
}

export class NodeService {
	state: AppState = createEmptyState();
	readonly browserClients = new Set<WebSocket>();
	private readonly controllers = new Map<string, AttachedSessionController>();
	private readonly knownModifiedAt = new Map<string, number>();
	private readonly createSessionController: typeof createRpcSessionController;
	private readonly readGitBranch: (cwd: string) => Promise<string | undefined>;
	private readonly harnesses: SessionHarnessProfile[];
	private readonly gitBranchCache = new Map<string, { value?: string; checkedAt: number }>();
	private readonly controllerContexts = new Map<string, AttachedControllerContext>();
	private readonly controllerRoutes = new WeakMap<AttachedSessionController, { sessionInstanceId: string }>();
	private destroyed = false;
	private pollTimer?: ReturnType<typeof setInterval>;
	private syncInFlight = false;
	private previousAgentDir = process.env[AGENT_DIR_ENV];

	constructor(
		readonly config: NodeConfig,
		dependencies: NodeServiceDependencies = {},
	) {
		this.createSessionController = dependencies.createSessionController ?? createRpcSessionController;
		this.readGitBranch = dependencies.readGitBranch ?? defaultReadGitBranch;
		this.harnesses = resolveNodeHarnesses(config);
	}

	static load(configPath: string) {
		return new NodeService(readNodeConfigFile(configPath));
	}

	async start(): Promise<void> {
		this.applyAgentDirEnv();
		this.touchLocalDevice();
		await this.syncSessionCatalog(true);
		this.pollTimer = setInterval(() => {
			void this.tick();
		}, this.config.pollIntervalMs);
	}

	async stop(): Promise<void> {
		this.destroyed = true;
		if (this.pollTimer) clearInterval(this.pollTimer);
		for (const controller of this.controllers.values()) {
			await controller.dispose();
		}
		this.controllers.clear();
		this.controllerContexts.clear();
		this.restoreAgentDirEnv();
	}

	registerBrowser(ws: WebSocket): void {
		this.browserClients.add(ws);
		sendWs(ws, createEnvelope("bootstrap", projectBrowserState(this.state)));
	}

	unregisterBrowser(ws: WebSocket): void {
		this.browserClients.delete(ws);
	}

	private broadcast(message: BrowserWsMessage): void {
		for (const client of this.browserClients) {
			sendWs(client, message);
		}
	}

	private applyAgentDirEnv(): void {
		this.previousAgentDir = process.env[AGENT_DIR_ENV];
		const primaryHarnessAgentDir = this.harnesses[0]?.agentDir;
		if (primaryHarnessAgentDir) {
			process.env[AGENT_DIR_ENV] = primaryHarnessAgentDir;
		}
	}

	private restoreAgentDirEnv(): void {
		if (this.previousAgentDir === undefined) {
			delete process.env[AGENT_DIR_ENV];
			return;
		}
		process.env[AGENT_DIR_ENV] = this.previousAgentDir;
	}

	private touchLocalDevice(broadcast = false): void {
		const device = {
			deviceId: this.config.deviceId,
			hostname: runtimeHostName(this.config.deviceId),
			label: this.config.label,
			platform: process.platform,
			nodeVersion: runtimeVersion(),
			lastSeenAt: Date.now(),
			connected: true,
		};
		this.state = upsertDevice(this.state, device);
		if (broadcast) {
			this.broadcast(createEnvelope("device.upsert", device));
		}
	}

	private async tick(): Promise<void> {
		this.touchLocalDevice();
		await this.syncSessionCatalog();
	}

	private publishSessionSnapshot(session: SessionRecord, timeline: AppState["timelines"][string]): void {
		this.state = applySessionSnapshot(this.state, session, timeline);
		this.broadcast(
			createEnvelope("session.snapshot", {
				session,
				timeline,
			}),
		);
	}

	private publishSessionUpsert(session: SessionRecord): void {
		const existing = this.state.sessions.find((item) => item.sessionInstanceId === session.sessionInstanceId);
		if (sameSessionRecord(existing, session)) return;
		this.state = upsertSession(this.state, session);
		this.broadcast(createEnvelope("session.upsert", session));
	}

	private publishSessionEvent(sessionInstanceId: string, event: Parameters<typeof applySessionEvent>[2]): void {
		this.state = applySessionEvent(this.state, sessionInstanceId, event);
		this.broadcast(createEnvelope("session.event", { sessionInstanceId, event }));
	}

	private removeSession(sessionInstanceId: string, reason: string): void {
		this.state = removeSessionFromState(this.state, sessionInstanceId);
		this.knownModifiedAt.delete(sessionInstanceId);
		this.controllerContexts.delete(sessionInstanceId);
		this.broadcast(createEnvelope("session.remove", { sessionInstanceId, reason }));
	}

	private publishCommandRecord(command: CommandRecord): void {
		this.state = upsertCommand(this.state, command);
		this.broadcast(createEnvelope("command.record", command));
	}

	private publishCommandResult(result: CommandResultPayload): void {
		const current = this.state.commands[result.requestId];
		if (current) {
			this.state = upsertCommand(this.state, {
				...current,
				sessionInstanceId: result.sessionInstanceId ?? current.sessionInstanceId,
				status: result.success ? "ack" : "failed",
				transport: result.transport ?? current.transport,
				error: result.error,
			});
		}
		this.broadcast(createEnvelope("command.result", result));
	}

	private async gitBranchForCwd(cwd: string): Promise<string | undefined> {
		const cached = this.gitBranchCache.get(cwd);
		if (cached && Date.now() - cached.checkedAt < GIT_BRANCH_TTL_MS) {
			return cached.value;
		}
		const value = await this.readGitBranch(cwd).catch(() => undefined);
		this.gitBranchCache.set(cwd, { value, checkedAt: Date.now() });
		return value;
	}

	private contextForSession(session: SessionRecord): AttachedControllerContext {
		return {
			cwd: session.cwd,
			projectName: session.projectName || projectNameFromCwd(session.cwd),
			harness: session.harness,
			createdAt: session.createdAt || Date.now(),
		};
	}

	private harnessProfileForSession(session: SessionRecord): SessionHarnessProfile {
		const byFile = session.sessionFile
			? this.harnesses.find((harness) => session.sessionFile?.startsWith(`${harness.sessionRoot}/`))
			: undefined;
		if (byFile) return byFile;
		const byId = this.harnesses.find((harness) => harness.id === session.harness.id);
		return byId ?? this.harnesses[0]!;
	}

	private harnessProfileForId(runtimeId: string): SessionHarnessProfile {
		const harness = this.harnesses.find((candidate) => candidate.id === runtimeId);
		if (!harness) {
			throw new BadRequestError(`Unknown runtime: ${runtimeId}`);
		}
		return harness;
	}

	private visibleSessionForProject(cwd: string, runtimeId: string): SessionRecord | undefined {
		return selectSessionTabs(this.state.sessions).find(
			(session) => session.harness.id === runtimeId && session.cwd === cwd,
		);
	}

	private projectEntryRecentProjects(workspaceDir: string): ProjectEntryResponse["recentProjects"] {
		return selectProjectSummaries(this.state.sessions).filter((project) =>
			pathIsWithinWorkspace(workspaceDir, project.cwd),
		);
	}

	private async createSavedSessionFile(cwd: string, harness: SessionHarnessProfile): Promise<string> {
		const { SessionManager } = await import("@oh-my-pi/pi-coding-agent/session/session-manager");
		const sessionDir =
			typeof SessionManager.getDefaultSessionDir === "function"
				? SessionManager.getDefaultSessionDir(cwd, harness.agentDir)
				: `${harness.sessionRoot}/--${Buffer.from(cwd).toString("base64url")}--`;
		const sessionManager = SessionManager.create(cwd, sessionDir);
		try {
			if (typeof (sessionManager as { ensureOnDisk?: () => Promise<void> }).ensureOnDisk === "function") {
				await sessionManager.ensureOnDisk();
			} else if (typeof sessionManager.flush === "function") {
				await sessionManager.flush();
			}
			const sessionFile = sessionManager.getSessionFile();
			if (!sessionFile) {
				throw new ConflictError(`Failed to create a saved session for ${cwd}`);
			}
			if (typeof (sessionManager as { close?: () => Promise<void> }).close === "function") {
				await sessionManager.close();
			}
			return sessionFile;
		} catch (error) {
			try {
				if (typeof (sessionManager as { close?: () => Promise<void> }).close === "function") {
					await sessionManager.close();
				}
			} catch {
				// best effort cleanup
			}
			throw error;
		}
	}

	private sessionHarnessLabel(session: Pick<SessionRecord, "harness">): string {
		return session.harness.label;
	}

	private controllerForSession(sessionInstanceId: string, sessionFile: string): AttachedSessionController | undefined {
		const direct = this.controllers.get(sessionInstanceId);
		if (direct) return direct;
		for (const [currentId, controller] of this.controllers) {
			if (controller.getOverlay().sessionFile !== sessionFile) continue;
			this.controllers.delete(currentId);
			this.controllers.set(sessionInstanceId, controller);
			const context = this.controllerContexts.get(currentId);
			if (context) {
				this.controllerContexts.delete(currentId);
				this.controllerContexts.set(sessionInstanceId, context);
			}
			const route = this.controllerRoutes.get(controller);
			if (route) route.sessionInstanceId = sessionInstanceId;
			return controller;
		}
		return undefined;
	}

	private rekeyAttachedController(
		sessionInstanceId: string,
		controller: AttachedSessionController,
		fallbackContext?: AttachedControllerContext,
	): string {
		const sessionFile = controller.getOverlay().sessionFile;
		if (!sessionFile) return sessionInstanceId;
		const nextSessionInstanceId = sessionInstanceIdForFile(this.config.deviceId, sessionFile);
		if (nextSessionInstanceId !== sessionInstanceId) {
			this.controllers.delete(sessionInstanceId);
			this.controllers.set(nextSessionInstanceId, controller);
			const context = this.controllerContexts.get(sessionInstanceId) ?? fallbackContext;
			if (context) {
				this.controllerContexts.delete(sessionInstanceId);
				this.controllerContexts.set(nextSessionInstanceId, {
					...context,
					createdAt: Date.now(),
				});
			}
			const route = this.controllerRoutes.get(controller);
			if (route) route.sessionInstanceId = nextSessionInstanceId;
		}
		return nextSessionInstanceId;
	}

	private async publishSyntheticAttachedSession(
		sessionInstanceId: string,
		controller: AttachedSessionController,
		context: AttachedControllerContext,
	): Promise<void> {
		const overlay = controller.getOverlay();
		const now = Date.now();
		const existing = this.state.sessions.find((item) => item.sessionInstanceId === sessionInstanceId);
		const gitBranch = await this.gitBranchForCwd(context.cwd);
		const session: SessionRecord = {
			sessionInstanceId,
			agentRuntimeId: overlay.agentRuntimeId,
			deviceId: this.config.deviceId,
			harness: context.harness,
			cwd: context.cwd,
			projectName: context.projectName,
			sessionId: overlay.sessionId ?? existing?.sessionId ?? "",
			sessionFile: overlay.sessionFile,
			sessionName: overlay.sessionName ?? existing?.sessionName,
			archived: false,
			model: overlay.model ?? existing?.model,
			thinkingLevel: overlay.thinkingLevel ?? existing?.thinkingLevel,
			isStreaming: overlay.isStreaming,
			queueSteerCount: overlay.queueSteerCount,
			queueFollowUpCount: overlay.queueFollowUpCount,
			queueStateSource: overlay.queueStateSource,
			controlState: "attached",
			capabilities: {
				fileBacked: Boolean(overlay.sessionFile),
				sdkAttached: false,
				rpcAttached: true,
				readOnly: false,
				promptControl: true,
				liveEvents: true,
				structured: true,
				degraded: false,
			},
			metrics: {
				...overlay.metrics,
				gitBranch: overlay.metrics.gitBranch ?? gitBranch,
			},
			createdAt: existing?.createdAt ?? context.createdAt,
			modifiedAt: now,
			lastEventAt: overlay.lastEventAt || now,
			status: "attached",
			source: "rpc",
			lastPreview: existing?.lastPreview ?? `New ${context.harness.label} session created through /new.`,
			warnings: overlay.warnings,
		};
		this.publishSessionSnapshot(session, this.state.timelines[sessionInstanceId] ?? []);
	}

	private async syncSessionCatalog(force = false): Promise<void> {
		if (this.syncInFlight || this.destroyed) return;
		this.syncInFlight = true;
		try {
			const discovered = (
				await Promise.all(
					this.harnesses.map(async (harness) => {
						const sessions = await listHarnessSessions(harness);
						return Promise.all(
							sessions.map(async ({ harness: sessionHarness, info }) => {
								const sessionInstanceId = sessionInstanceIdForFile(this.config.deviceId, info.path);
								const controller = this.controllerForSession(sessionInstanceId, info.path);
								const overlay = controller?.getOverlay();
								const gitBranch = await this.gitBranchForCwd(info.cwd);
								return {
									harness: sessionHarness,
									info,
									sessionInstanceId,
									controller,
									overlay,
									gitBranch,
								};
							}),
						);
					}),
				)
			).flat();
			const snapshots = await Promise.all(
				discovered.map(async ({ harness, info, sessionInstanceId, controller, overlay, gitBranch }) => ({
					harness,
					info,
					sessionInstanceId,
					controller,
					overlay,
					snapshot: await openSessionSnapshot(this.config.deviceId, info, {
						harness,
						overlay,
						gitBranch,
					}),
				})),
			);
			const seen = new Set<string>();

			for (const item of snapshots) {
				seen.add(item.sessionInstanceId);
				const modifiedAt = item.info.modified.getTime();
				const current = this.state.sessions.find((session) => session.sessionInstanceId === item.sessionInstanceId);
				const needsRefresh = force || this.knownModifiedAt.get(item.sessionInstanceId) !== modifiedAt || !current;
				this.knownModifiedAt.set(item.sessionInstanceId, modifiedAt);
				if (item.controller && item.overlay?.isStreaming && current) {
					this.publishSessionUpsert(item.snapshot.session);
					continue;
				}
				if (needsRefresh) {
					this.publishSessionSnapshot(item.snapshot.session, item.snapshot.timeline);
				} else {
					this.publishSessionUpsert(item.snapshot.session);
				}
			}

			for (const [sessionInstanceId, controller] of this.controllers) {
				if (seen.has(sessionInstanceId)) continue;
				const context = this.controllerContexts.get(sessionInstanceId);
				if (!context) continue;
				seen.add(sessionInstanceId);
				await this.publishSyntheticAttachedSession(sessionInstanceId, controller, context);
			}

			for (const session of [...this.state.sessions]) {
				if (!seen.has(session.sessionInstanceId)) {
					const controller = this.controllers.get(session.sessionInstanceId);
					if (controller) {
						await controller.dispose();
						this.controllers.delete(session.sessionInstanceId);
						this.controllerContexts.delete(session.sessionInstanceId);
					}
					this.removeSession(session.sessionInstanceId, "session-file-missing");
				}
			}
		} finally {
			this.syncInFlight = false;
		}
	}

	private updateAttachedSessionState(sessionInstanceId: string): void {
		const current = this.state.sessions.find((item) => item.sessionInstanceId === sessionInstanceId);
		const controller = this.controllers.get(sessionInstanceId);
		if (!current || !controller) return;
		const overlay = controller.getOverlay();
		if (overlay.sessionFile && current.sessionFile && overlay.sessionFile !== current.sessionFile) {
			return;
		}
		const next: SessionRecord = {
			...current,
			agentRuntimeId: overlay.agentRuntimeId,
			sessionId: overlay.sessionId ?? current.sessionId,
			sessionName: overlay.sessionName ?? current.sessionName,
			model: overlay.model ?? current.model,
			thinkingLevel: overlay.thinkingLevel ?? current.thinkingLevel,
			isStreaming: overlay.isStreaming,
			queueSteerCount: overlay.queueSteerCount,
			queueFollowUpCount: overlay.queueFollowUpCount,
			queueStateSource: overlay.queueStateSource,
			controlState: "attached",
			capabilities: {
				...current.capabilities,
				fileBacked: true,
				sdkAttached: false,
				rpcAttached: true,
				readOnly: false,
				promptControl: true,
				liveEvents: true,
				structured: true,
				degraded: false,
			},
			metrics: {
				...current.metrics,
				...overlay.metrics,
				gitBranch: overlay.metrics.gitBranch ?? current.metrics.gitBranch,
			},
			status: "attached",
			source: "rpc",
			warnings: overlay.warnings,
			lastEventAt: overlay.lastEventAt,
		};
		this.publishSessionUpsert(next);
	}

	async getSessionHelpers(sessionInstanceId: string): Promise<SessionHelpers> {
		const controller = this.controllers.get(sessionInstanceId);
		if (!controller) {
			return {
				models: [],
				thinkingLevels: [],
				nativeCommands: [],
				slashCommands: [],
				skills: [],
				requiresAttach: true,
			};
		}
		return controller.getHelpers();
	}

	async getSessionDetail(sessionInstanceId: string): Promise<SessionDetail> {
		const session = this.state.sessions.find((item) => item.sessionInstanceId === sessionInstanceId);
		if (!session) throw new NotFoundError(`Unknown session: ${sessionInstanceId}`);
		return {
			session,
			timeline: this.state.timelines[sessionInstanceId] ?? [],
			helpers: await this.getSessionHelpers(sessionInstanceId),
		};
	}

	async getProjectEntry(): Promise<ProjectEntryResponse> {
		const workspaceDir = await resolveWorkspaceRoot(this.config.workspaceDir);
		return {
			workspaceDir,
			runtimes: this.harnesses.map(({ id, label }) => ({ id, label })),
			recentProjects: this.projectEntryRecentProjects(workspaceDir),
		};
	}

	async browseProjects(requestedPath?: string): Promise<ProjectBrowseResponse> {
		const browseState = await resolveWorkspaceBrowse(this.config.workspaceDir, requestedPath);
		return {
			...browseState,
			directories: await listWorkspaceDirectories(browseState.currentPath),
		};
	}

	private async launchProjectSession(harness: SessionHarnessProfile, cwd: string): Promise<ProjectLaunchResponse> {
		const existing = this.visibleSessionForProject(cwd, harness.id);
		if (existing) {
			return {
				...(await this.getSessionDetail(existing.sessionInstanceId)),
				created: false,
			};
		}

		const sessionFile = await this.createSavedSessionFile(cwd, harness);
		const sessionInstanceId = sessionInstanceIdForFile(this.config.deviceId, sessionFile);
		await this.syncSessionCatalog(true);
		const createdSession = this.state.sessions.find((session) => session.sessionInstanceId === sessionInstanceId);
		if (!createdSession) {
			throw new NotFoundError(`Created session could not be discovered: ${sessionFile}`);
		}
		const attachResult = await this.attachSession(sessionInstanceId, true);
		if (!attachResult.success) {
			throw new ConflictError(attachResult.error ?? "Failed to attach the new session.");
		}
		return {
			...(await this.getSessionDetail(sessionInstanceId)),
			created: true,
		};
	}

	async openProject(runtimeId: string, cwd: string): Promise<ProjectLaunchResponse> {
		const harness = this.harnessProfileForId(runtimeId);
		const resolved = await resolveExistingProjectPath(this.config.workspaceDir, cwd);
		return await this.launchProjectSession(harness, resolved.cwd);
	}

	async createProject(runtimeId: string, parentPath: string, projectName: string): Promise<ProjectLaunchResponse> {
		const harness = this.harnessProfileForId(runtimeId);
		const resolved = await resolveCreateProjectPath(this.config.workspaceDir, parentPath, projectName);
		await createProjectDirectory(resolved.cwd);
		return await this.launchProjectSession(harness, resolved.cwd);
	}

	async attachSession(sessionInstanceId: string, confirmTakeover = true): Promise<CommandResultPayload> {
		const session = this.state.sessions.find((item) => item.sessionInstanceId === sessionInstanceId);
		if (!session) throw new NotFoundError(`Unknown session: ${sessionInstanceId}`);
		if (session.status === "offline") throw new ConflictError("Session is offline");
		if (!confirmTakeover) {
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: false,
				transport: "rpc",
				error: "Attach requires takeover confirmation.",
			};
		}
		if (this.controllers.has(sessionInstanceId)) {
			this.controllerContexts.set(sessionInstanceId, this.contextForSession(session));
			await this.syncSessionCatalog(true);
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: true,
				transport: "rpc",
			};
		}
		if (!session.sessionFile) {
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: false,
				transport: "rpc",
				error: "Session file is unavailable for attachment.",
			};
		}
		if (!existsSync(session.cwd)) {
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: false,
				transport: "rpc",
				error: `Session working directory is unavailable: ${session.cwd}`,
			};
		}
		const harness = this.harnessProfileForSession(session);
		try {
			const route = { sessionInstanceId };
			const controller = await this.createSessionController({
				sessionFile: session.sessionFile,
				cwd: session.cwd,
				agentDir: harness.agentDir,
				loadExtensions: this.config.rpcLoadExtensions ?? true,
				agentCommand: harness.agentCommand,
				onEvent: (event) => this.publishSessionEvent(route.sessionInstanceId, event),
				onState: () => this.updateAttachedSessionState(route.sessionInstanceId),
			});
			this.controllerRoutes.set(controller, route);
			this.controllerContexts.set(sessionInstanceId, this.contextForSession(session));
			this.controllers.set(sessionInstanceId, controller);
			this.updateAttachedSessionState(sessionInstanceId);
			await this.syncSessionCatalog(true);
			this.publishSessionEvent(sessionInstanceId, {
				kind: "note",
				ts: Date.now(),
				noteType: "status",
				level: "info",
				text: `Session attached through ${this.sessionHarnessLabel(session)} RPC mode.`,
			});
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: true,
				transport: "rpc",
			};
		} catch (error) {
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: false,
				transport: "rpc",
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}

	async detachSession(sessionInstanceId: string): Promise<CommandResultPayload> {
		const session = this.state.sessions.find((item) => item.sessionInstanceId === sessionInstanceId);
		if (!session) throw new NotFoundError(`Unknown session: ${sessionInstanceId}`);
		const controller = this.controllers.get(sessionInstanceId);
		if (controller) {
			await controller.dispose();
			this.controllers.delete(sessionInstanceId);
			this.controllerContexts.delete(sessionInstanceId);
		}
		await this.syncSessionCatalog(true);
		return {
			requestId: crypto.randomUUID(),
			sessionInstanceId,
			success: true,
			transport: "rpc",
		};
	}

	async issuePrompt(
		sessionInstanceId: string,
		mode: CommandRecord["mode"],
		text: string,
	): Promise<CommandResultPayload> {
		const session = this.state.sessions.find((item) => item.sessionInstanceId === sessionInstanceId);
		if (!session) throw new NotFoundError(`Unknown session: ${sessionInstanceId}`);
		if (session.status === "offline") throw new ConflictError("Session is offline");
		const parsedNativeCommand = parseNativePiCommand(text);
		if (parsedNativeCommand?.kind === "unsupported") {
			throw new BadRequestError(
				`/${parsedNativeCommand.command} is an interactive terminal command and is not supported by the browser RPC surface. Use the terminal for that command.`,
			);
		}
		if (session.controlState !== "attached" || !session.capabilities.promptControl) {
			throw new ConflictError("Session is read-only. Attach it before sending prompts.");
		}
		if (parsedNativeCommand?.kind === "supported") {
			const descriptor = nativePiCommandForName(parsedNativeCommand.command);
			if (session.isStreaming && descriptor.requiresIdle) {
				throw new ConflictError(
					`/${parsedNativeCommand.command} requires an idle attached session. Stop or wait first.`,
				);
			}
		} else if (session.isStreaming && mode === "normal") {
			throw new ConflictError("Session is busy. Use Steer or Follow-up.");
		}
		const requestId = crypto.randomUUID();
		const record: CommandRecord = {
			requestId,
			sessionInstanceId,
			issuedAt: Date.now(),
			origin: "web",
			mode,
			text,
			nativeCommand: parsedNativeCommand?.kind === "supported" ? parsedNativeCommand.command : undefined,
			transport: "rpc",
			status: "pending",
		};
		this.publishCommandRecord(record);
		const controller = this.controllers.get(sessionInstanceId);
		let resultSessionInstanceId = sessionInstanceId;
		const response = controller
			? parsedNativeCommand?.kind === "supported"
				? await controller.runNativeCommand(parsedNativeCommand.command, parsedNativeCommand.args)
				: await controller.prompt(mode, text)
			: { success: false, error: "Session is read-only. Attach it before sending prompts." };
		if (controller && parsedNativeCommand?.kind === "supported" && response.success) {
			resultSessionInstanceId = this.rekeyAttachedController(
				sessionInstanceId,
				controller,
				this.contextForSession(session),
			);
			await this.syncSessionCatalog(true);
			if (resultSessionInstanceId !== sessionInstanceId) {
				this.publishSessionEvent(resultSessionInstanceId, {
					kind: "note",
					ts: Date.now(),
					noteType: "status",
					level: "info",
					text: `/${parsedNativeCommand.command} moved control to this ${this.sessionHarnessLabel(session)} session.`,
				});
			}
		}
		const result: CommandResultPayload = {
			requestId,
			sessionInstanceId: resultSessionInstanceId,
			success: response.success,
			transport: "rpc",
			error: response.error,
			payload: response.payload,
		};
		this.publishCommandResult(result);
		return result;
	}

	async abortSession(sessionInstanceId: string): Promise<CommandResultPayload> {
		const controller = this.controllers.get(sessionInstanceId);
		if (!controller) {
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: false,
				transport: "rpc",
				error: "Session is not attached.",
			};
		}
		const result = await controller.abort();
		const payload: CommandResultPayload = {
			requestId: crypto.randomUUID(),
			sessionInstanceId,
			success: result.success,
			transport: "rpc",
			error: result.error,
		};
		if (payload.success) {
			this.publishSessionEvent(sessionInstanceId, {
				kind: "note",
				ts: Date.now(),
				noteType: "status",
				level: "warning",
				text: "Abort requested from the web UI.",
			});
		}
		return payload;
	}

	async setSessionModel(sessionInstanceId: string, provider: string, modelId: string): Promise<CommandResultPayload> {
		const controller = this.controllers.get(sessionInstanceId);
		if (!controller) {
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: false,
				transport: "rpc",
				error: "Attach the session before switching models.",
			};
		}
		const result = await controller.setModel(provider, modelId);
		const payload: CommandResultPayload = {
			requestId: crypto.randomUUID(),
			sessionInstanceId,
			success: result.success,
			transport: "rpc",
			error: result.error,
		};
		if (payload.success) {
			this.updateAttachedSessionState(sessionInstanceId);
		}
		return payload;
	}

	async setSessionThinkingLevel(sessionInstanceId: string, level: ThinkingLevel): Promise<CommandResultPayload> {
		const controller = this.controllers.get(sessionInstanceId);
		if (!controller) {
			return {
				requestId: crypto.randomUUID(),
				sessionInstanceId,
				success: false,
				transport: "rpc",
				error: "Attach the session before changing the thinking level.",
			};
		}
		const result = await controller.setThinkingLevel(level);
		const payload: CommandResultPayload = {
			requestId: crypto.randomUUID(),
			sessionInstanceId,
			success: result.success,
			transport: "rpc",
			error: result.error,
		};
		if (payload.success) {
			this.updateAttachedSessionState(sessionInstanceId);
		}
		return payload;
	}
}

export function loadNodeService(configPath = nodeConfigPath()) {
	return NodeService.load(configPath);
}
