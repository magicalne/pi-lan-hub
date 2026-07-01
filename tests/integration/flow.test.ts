import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type {
	BrowserWsMessage,
	CommandResultPayload,
	ProjectBrowseResponse,
	ProjectEntryResponse,
	ProjectLaunchResponse,
	ProjectSummary,
	SessionHelpers,
} from "@pi-lan-hub/protocol";
import { NodeConfigSchema } from "@pi-lan-hub/shared";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createNodeServer } from "../../apps/node/src/server.ts";
import { appendPiSessionMessage, getFreePort, makeTempDir, removeTempDir, seedPiSession, waitFor } from "../helpers.ts";

const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
	while (cleanup.length) {
		const dispose = cleanup.pop();
		if (dispose) await dispose();
	}
});

function metrics(gitBranch?: string) {
	return {
		userMessages: 1,
		assistantMessages: 1,
		toolExecutions: 0,
		totalMessages: 2,
		inputTokens: 1200,
		outputTokens: 800,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		totalTokens: 2000,
		estimatedCostUsd: 0,
		contextTokens: 2000,
		contextWindow: 200000,
		contextPercent: 1,
		contextRemaining: 198000,
		gitBranch,
	};
}

describe("node-only session-folder + rpc integration", () => {
	it("serves sessions, attaches for control, switches models, prompts, aborts, and streams browser updates", async () => {
		const dataDir = await makeTempDir("pi-lan-node-flow-data-");
		const agentDir = await makeTempDir("pi-lan-node-flow-agent-");
		const projectDir = await makeTempDir("pi-lan-node-flow-project-");
		cleanup.push(() => removeTempDir(dataDir));
		cleanup.push(() => removeTempDir(agentDir));
		cleanup.push(() => removeTempDir(projectDir));
		const sessionFile = await seedPiSession({
			agentDir,
			cwd: projectDir,
			sessionName: "integration",
			userText: "Read this session from disk.",
			assistantText: "Session file seeded successfully.",
		});
		const port = await getFreePort();
		const prompted: Array<{ mode: string; text: string; sessionFile: string }> = [];
		const modelsSet: string[] = [];
		let aborted = 0;
		const nativeCommands: Array<{ command: string; args: string }> = [];

		const server = await createNodeServer({
			config: NodeConfigSchema.parse({
				deviceId: "node-1",
				host: "127.0.0.1",
				port,
				label: "Test Node",
				allowPrivateOnly: false,
				dataDir,
				workspaceDir: dataDir,
				agentDir: agentDir,
				agentCommand: "omp",
				rpcLoadExtensions: false,
				pollIntervalMs: 200,
				terminalHistoryLines: 50,
			}),
			serviceDependencies: {
				createSessionController: async (options) => {
					let overlay = {
						agentRuntimeId: `rpc::${options.sessionFile}`,
						sessionFile: options.sessionFile,
						sessionId: "seeded-session",
						sessionName: "integration" as string | undefined,
						model: "anthropic/claude-sonnet-4-5",
						thinkingLevel: "medium",
						isStreaming: false,
						queueSteerCount: 0,
						queueFollowUpCount: 0,
						queueStateSource: "authoritative" as const,
						lastEventAt: Date.now(),
						warnings: [] as string[],
						metrics: metrics("main"),
					};
					return {
						getOverlay: () => overlay,
						async getHelpers(): Promise<SessionHelpers> {
							const thinkingLevels: SessionHelpers["thinkingLevels"] =
								overlay.model === "openai/gpt-5.4"
									? ["off", "minimal", "low", "medium", "high", "xhigh"]
									: ["off", "minimal", "low", "medium", "high"];
							return {
								models: [
									{
										provider: "anthropic",
										modelId: "claude-sonnet-4-5",
										label: "Claude Sonnet 4.5",
										contextWindow: 200000,
										reasoning: true,
										selected: overlay.model === "anthropic/claude-sonnet-4-5",
									},
									{
										provider: "openai",
										modelId: "gpt-5.4",
										label: "GPT-5.4",
										contextWindow: 400000,
										reasoning: true,
										selected: overlay.model === "openai/gpt-5.4",
									},
								],
								thinkingLevels,
								nativeCommands: [
									{
										name: "new",
										description: "Start a fresh agent session",
										insertText: "/new ",
										requiresIdle: true,
										changesSession: true,
									},
									{
										name: "compact",
										description: "Compact context",
										insertText: "/compact ",
										argumentHint: "[instructions]",
										requiresIdle: true,
										changesSession: false,
									},
								],
								slashCommands: [{ name: "review", description: "Review current changes", insertText: "/review " }],
								skills: [
									{
										name: "browser-tools",
										description: "Interactive browser automation",
										insertText: "/skill:browser-tools ",
									},
								],
								requiresAttach: false,
							};
						},
						async prompt(mode, text) {
							prompted.push({ mode, text, sessionFile: options.sessionFile });
							overlay = {
								...overlay,
								isStreaming: true,
								lastEventAt: Date.now(),
								queueFollowUpCount: mode === "followUp" ? 1 : 0,
								metrics: { ...overlay.metrics, contextPercent: 2, contextTokens: 4000, contextRemaining: 196000 },
							};
							options.onState(overlay);
							options.onEvent({
								kind: "message.start",
								ts: Date.now(),
								messageId: "assistant:test",
								role: "assistant",
								text: "Attached controller reply.",
							});
							options.onEvent({
								kind: "message.delta",
								ts: Date.now(),
								messageId: "assistant:test",
								delta: "Attached controller reply.",
								text: "Attached controller reply.",
							});
							return { success: true };
						},
						async runNativeCommand(command, args) {
							nativeCommands.push({ command, args });
							if (command === "new") {
								overlay = {
									...overlay,
									agentRuntimeId: "rpc::/tmp/new-rpc-session.jsonl",
									sessionFile: "/tmp/new-rpc-session.jsonl",
									sessionId: "new-rpc-session",
									sessionName: undefined,
									isStreaming: false,
									lastEventAt: Date.now(),
								};
								options.onState(overlay);
							}
							options.onEvent({
								kind: "note",
								ts: Date.now(),
								noteType: "status",
								level: "info",
								text: `Native command /${command} ${args}`.trim(),
							});
							return { success: true, payload: { command, args } };
						},
						async abort() {
							aborted += 1;
							overlay = {
								...overlay,
								isStreaming: false,
								lastEventAt: Date.now(),
								queueFollowUpCount: 0,
							};
							options.onState(overlay);
							options.onEvent({
								kind: "note",
								ts: Date.now(),
								noteType: "status",
								level: "warning",
								text: "Abort handled by fake controller.",
							});
							return { success: true };
						},
						async setModel(provider, modelId) {
							modelsSet.push(`${provider}/${modelId}`);
							overlay = {
								...overlay,
								model: `${provider}/${modelId}`,
								lastEventAt: Date.now(),
								metrics: {
									...overlay.metrics,
									contextWindow: provider === "openai" ? 400000 : 200000,
								},
							};
							options.onState(overlay);
							return { success: true };
						},
						async setThinkingLevel(level) {
							overlay = {
								...overlay,
								thinkingLevel: level,
								lastEventAt: Date.now(),
							};
							options.onState(overlay);
							return { success: true };
						},
						async dispose() {},
					};
				},
			},
		});
		await server.start();
		cleanup.push(() => server.stop());

		const wsMessages: BrowserWsMessage[] = [];
		const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/browser`);
		await new Promise<void>((resolve) => {
			ws.once("message", (raw) => {
				wsMessages.push(JSON.parse(String(raw)) as BrowserWsMessage);
				resolve();
			});
		});
		ws.on("message", (raw) => {
			wsMessages.push(JSON.parse(String(raw)) as BrowserWsMessage);
		});
		cleanup.push(
			() =>
				new Promise<void>((resolve) => {
					ws.once("close", () => resolve());
					ws.close();
				}),
		);

		await waitFor(() => server.service.state.sessions.length === 1);

		const healthResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
		expect(healthResponse.ok).toBe(true);
		const sessionsResponse = await fetch(`http://127.0.0.1:${port}/api/sessions`);
		expect(sessionsResponse.ok).toBe(true);
		const sessions = (await sessionsResponse.json()) as ProjectSummary[];
		expect(sessions).toHaveLength(1);
		const sessionId = sessions[0]!.runtimes[0]!.sessionInstanceId;
		expect(sessions[0]!.runtimes[0]!.controlState).toBe("read-only");

		const detailResponse = await fetch(`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}`);
		expect(detailResponse.ok).toBe(true);
		const detail = (await detailResponse.json()) as {
			session: { sessionFile?: string; controlState: string };
			timeline: Array<{ text?: string }>;
			helpers: { requiresAttach: boolean };
		};
		expect(detail.session.sessionFile).toBe(sessionFile);
		expect(detail.session.controlState).toBe("read-only");
		expect(detail.timeline.at(-1)?.text).toContain("seeded successfully");
		expect(detail.helpers.requiresAttach).toBe(true);

		const attachResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/attach`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ confirmTakeover: true }),
			},
		);
		expect(attachResponse.ok).toBe(true);
		await waitFor(
			() =>
				server.service.state.sessions.find((item) => item.sessionInstanceId === sessionId)?.controlState === "attached",
		);

		const helpersResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/helpers`,
		);
		expect(helpersResponse.ok).toBe(true);
		const helpers = (await helpersResponse.json()) as SessionHelpers;
		expect(helpers.models.map((item) => item.label)).toContain("GPT-5.4");
		expect(helpers.thinkingLevels).toEqual(["off", "minimal", "low", "medium", "high"]);
		expect(helpers.nativeCommands.map((item) => item.insertText)).toContain("/compact ");
		expect(helpers.slashCommands[0]?.insertText).toBe("/review ");
		expect(helpers.skills[0]?.insertText).toBe("/skill:browser-tools ");

		const nativeCommandResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/prompt`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ text: "/compact Focus on auth risks", mode: "normal" }),
			},
		);
		expect(nativeCommandResponse.ok).toBe(true);
		await waitFor(() => nativeCommands.length === 1);
		expect(nativeCommands[0]).toEqual({ command: "compact", args: "Focus on auth risks" });

		const modelResponse = await fetch(`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/model`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ provider: "openai", modelId: "gpt-5.4" }),
		});
		expect(modelResponse.ok).toBe(true);
		await waitFor(() => modelsSet.includes("openai/gpt-5.4"));
		await waitFor(
			() =>
				server.service.state.sessions.find((item) => item.sessionInstanceId === sessionId)?.model === "openai/gpt-5.4",
		);
		const refreshedHelpersResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/helpers`,
		);
		expect(refreshedHelpersResponse.ok).toBe(true);
		const refreshedHelpers = (await refreshedHelpersResponse.json()) as SessionHelpers;
		expect(refreshedHelpers.thinkingLevels).toContain("xhigh");

		const thinkingResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/thinking`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ level: "xhigh" }),
			},
		);
		expect(thinkingResponse.ok).toBe(true);
		await waitFor(
			() =>
				server.service.state.sessions.find((item) => item.sessionInstanceId === sessionId)?.thinkingLevel === "xhigh",
		);

		const promptResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/prompt`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ text: "continue", mode: "normal" }),
			},
		);
		expect(promptResponse.ok).toBe(true);
		const promptResult = (await promptResponse.json()) as CommandResultPayload;
		expect(promptResult.success).toBe(true);
		await waitFor(() => prompted.length === 1);
		expect(prompted[0]).toMatchObject({ mode: "normal", text: "continue", sessionFile });
		await waitFor(() =>
			(server.service.state.timelines[sessionId] ?? []).some((item) =>
				item.text?.includes("Attached controller reply."),
			),
		);

		const abortResponse = await fetch(`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/abort`, {
			method: "POST",
		});
		expect(abortResponse.ok).toBe(true);
		await waitFor(() => aborted === 1);
		await waitFor(
			() => server.service.state.sessions.find((item) => item.sessionInstanceId === sessionId)?.isStreaming === false,
		);

		const newSessionResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/prompt`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ text: "/new", mode: "normal" }),
			},
		);
		expect(newSessionResponse.ok).toBe(true);
		const newSessionResult = (await newSessionResponse.json()) as CommandResultPayload;
		expect(newSessionResult.success).toBe(true);
		expect(newSessionResult.sessionInstanceId).toBeTruthy();
		expect(newSessionResult.sessionInstanceId).not.toBe(sessionId);
		await waitFor(() =>
			server.service.state.sessions.some(
				(item) =>
					item.sessionInstanceId === newSessionResult.sessionInstanceId &&
					item.controlState === "attached" &&
					item.sessionFile === "/tmp/new-rpc-session.jsonl",
			),
		);
		const projectedTabsResponse = await fetch(`http://127.0.0.1:${port}/api/sessions`);
		expect(projectedTabsResponse.ok).toBe(true);
		const projectedTabs = (await projectedTabsResponse.json()) as ProjectSummary[];
		expect(projectedTabs).toHaveLength(1);
		expect(projectedTabs[0]).toMatchObject({
			runtimes: [
				expect.objectContaining({
					sessionInstanceId: newSessionResult.sessionInstanceId,
					controlState: "attached",
				}),
			],
		});

		const detachResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(newSessionResult.sessionInstanceId!)}/detach`,
			{
				method: "POST",
			},
		);
		expect(detachResponse.ok).toBe(true);
		await waitFor(() =>
			server.service.state.sessions.every((item) => item.sessionInstanceId !== newSessionResult.sessionInstanceId),
		);

		expect(wsMessages.some((message) => message.type === "bootstrap")).toBe(true);
		expect(wsMessages.some((message) => message.type === "session.upsert")).toBe(true);
		expect(wsMessages.some((message) => message.type === "session.event")).toBe(true);
	});

	it("lists one non-archived tab session per project and harness and skips newer archived sessions", async () => {
		const dataDir = await makeTempDir("pi-lan-node-multi-data-");
		const harnessRoot = await makeTempDir("pi-lan-node-multi-harnesses-");
		const ompAgentDir = join(harnessRoot, ".omp", "agent");
		const piAgentDir = join(harnessRoot, ".pi", "agent");
		cleanup.push(() => removeTempDir(dataDir));
		cleanup.push(() => removeTempDir(harnessRoot));
		await seedPiSession({
			agentDir: ompAgentDir,
			cwd: "/tmp/project-dedupe",
			sessionName: "visible session",
			assistantText: "Visible project session.",
		});
		await new Promise((resolve) => setTimeout(resolve, 25));
		await seedPiSession({
			agentDir: ompAgentDir,
			cwd: "/tmp/project-dedupe",
			sessionName: "archive/newer-run",
			assistantText: "Newer archived project session.",
		});
		await seedPiSession({
			agentDir: piAgentDir,
			cwd: "/tmp/project-dedupe",
			sessionName: "legacy pi session",
			assistantText: "Legacy pi project session.",
		});
		const port = await getFreePort();
		const server = await createNodeServer({
			config: NodeConfigSchema.parse({
				deviceId: "node-projects",
				host: "127.0.0.1",
				port,
				label: "Project Node",
				allowPrivateOnly: false,
				dataDir,
				workspaceDir: dataDir,
				agentDir: ompAgentDir,
				agentCommand: "omp",
				rpcLoadExtensions: false,
				pollIntervalMs: 200,
				terminalHistoryLines: 50,
			}),
		});
		await server.start();
		cleanup.push(() => server.stop());

		await waitFor(() => server.service.state.sessions.length === 3);
		const response = await fetch(`http://127.0.0.1:${port}/api/sessions`);
		expect(response.ok).toBe(true);
		const projects = (await response.json()) as ProjectSummary[];
		expect(projects).toHaveLength(1);
		expect(projects[0]).toMatchObject({
			projectName: "project-dedupe",
			runtimes: expect.arrayContaining([
				expect.objectContaining({
					runtimeId: "omp",
					sessionName: "visible session",
					controlState: "read-only",
				}),
				expect.objectContaining({
					runtimeId: "pi",
					sessionName: "legacy pi session",
					controlState: "read-only",
				}),
			]),
		});

		const bootstrapResponse = await fetch(`http://127.0.0.1:${port}/api/bootstrap`);
		expect(bootstrapResponse.ok).toBe(true);
		const bootstrap = (await bootstrapResponse.json()) as {
			projects: ProjectSummary[];
			sessions: Array<{
				sessionInstanceId: string;
				sessionName?: string;
				archived: boolean;
				harness: { id: string; label: string };
			}>;
		};
		expect(bootstrap.projects).toHaveLength(1);
		expect(bootstrap.projects[0]).toMatchObject({
			projectName: "project-dedupe",
			runtimes: expect.arrayContaining([
				expect.objectContaining({ runtimeId: "omp", sessionName: "visible session" }),
				expect.objectContaining({ runtimeId: "pi", sessionName: "legacy pi session" }),
			]),
		});
		expect(bootstrap.sessions).toHaveLength(2);

		const wsBootstrap = await new Promise<BrowserWsMessage>((resolve) => {
			const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/browser`);
			ws.once("message", (raw) => {
				resolve(JSON.parse(String(raw)) as BrowserWsMessage);
				ws.close();
			});
		});
		expect(wsBootstrap.type).toBe("bootstrap");
		if (wsBootstrap.type === "bootstrap") {
			expect(wsBootstrap.payload.projects).toHaveLength(1);
			expect(wsBootstrap.payload.projects[0]).toMatchObject({
				projectName: "project-dedupe",
				runtimes: expect.arrayContaining([
					expect.objectContaining({ runtimeId: "omp", sessionName: "visible session" }),
					expect.objectContaining({ runtimeId: "pi", sessionName: "legacy pi session" }),
				]),
			});
			expect(wsBootstrap.payload.sessions).toHaveLength(2);
		}

		const ompSession = bootstrap.sessions.find((session) => session.harness.id === "omp");
		expect(ompSession).toBeTruthy();
		const detailResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(ompSession!.sessionInstanceId)}`,
		);
		expect(detailResponse.ok).toBe(true);
		const detail = (await detailResponse.json()) as {
			session: { sessionName?: string; archived: boolean; harness: { id: string; label: string } };
		};
		expect(detail.session).toMatchObject({
			sessionName: "visible session",
			archived: false,
			harness: { id: "omp", label: "OMP" },
		});
	});

	it("scopes project entry to workspaceDir, reuses existing tabs, and creates new sessions", async () => {
		const dataDir = await makeTempDir("pi-lan-node-project-entry-data-");
		const agentDir = await makeTempDir("pi-lan-node-project-entry-agent-");
		const workspaceDir = await makeTempDir("pi-lan-node-project-entry-workspace-");
		const existingProjectDir = join(workspaceDir, "api-server");
		const unseenProjectDir = join(workspaceDir, "mobile-app");
		const parentProjectDir = join(workspaceDir, "client-work");
		cleanup.push(() => removeTempDir(dataDir));
		cleanup.push(() => removeTempDir(agentDir));
		cleanup.push(() => removeTempDir(workspaceDir));
		await mkdir(existingProjectDir, { recursive: true });
		await mkdir(unseenProjectDir, { recursive: true });
		await mkdir(parentProjectDir, { recursive: true });
		const existingSessionFile = await seedPiSession({
			agentDir,
			cwd: existingProjectDir,
			sessionName: "existing review",
			assistantText: "Existing project session.",
		});
		const port = await getFreePort();
		const attachedCwds: string[] = [];

		const server = await createNodeServer({
			config: NodeConfigSchema.parse({
				deviceId: "node-project-entry",
				host: "127.0.0.1",
				port,
				label: "Project Entry Node",
				allowPrivateOnly: false,
				dataDir,
				workspaceDir,
				agentDir: agentDir,
				agentCommand: "omp",
				rpcLoadExtensions: false,
				pollIntervalMs: 200,
				terminalHistoryLines: 50,
			}),
			serviceDependencies: {
				readGitBranch: async (cwd) => (cwd.includes("api-server") ? "main" : "feature/project-entry"),
				createSessionController: async (options) => {
					attachedCwds.push(options.cwd);
					let overlay = {
						agentRuntimeId: `rpc::${options.sessionFile}`,
						sessionFile: options.sessionFile,
						sessionId: `session-${attachedCwds.length}`,
						sessionName: options.cwd.includes("api-server") ? "existing review" : undefined,
						model: "anthropic/claude-sonnet-4-5",
						thinkingLevel: "medium",
						isStreaming: false,
						queueSteerCount: 0,
						queueFollowUpCount: 0,
						queueStateSource: "authoritative" as const,
						lastEventAt: Date.now(),
						warnings: [] as string[],
						metrics: metrics(options.cwd.includes("api-server") ? "main" : "feature/project-entry"),
					};
					return {
						getOverlay: () => overlay,
						async getHelpers(): Promise<SessionHelpers> {
							return {
								models: [],
								thinkingLevels: ["off", "minimal", "low", "medium", "high"],
								nativeCommands: [],
								slashCommands: [],
								skills: [],
								requiresAttach: false,
							};
						},
						async prompt() {
							return { success: true };
						},
						async runNativeCommand() {
							return { success: true };
						},
						async abort() {
							return { success: true };
						},
						async setModel(provider, modelId) {
							overlay = { ...overlay, model: `${provider}/${modelId}`, lastEventAt: Date.now() };
							options.onState(overlay);
							return { success: true };
						},
						async setThinkingLevel(level) {
							overlay = { ...overlay, thinkingLevel: level, lastEventAt: Date.now() };
							options.onState(overlay);
							return { success: true };
						},
						async dispose() {},
					};
				},
			},
		});
		await server.start();
		cleanup.push(() => server.stop());

		await waitFor(() => server.service.state.sessions.length === 1);

		const entryResponse = await fetch(`http://127.0.0.1:${port}/api/projects/entry`);
		expect(entryResponse.ok).toBe(true);
		const entry = (await entryResponse.json()) as ProjectEntryResponse;
		expect(entry.workspaceDir).toBe(workspaceDir);
		expect(entry.runtimes).toEqual([{ id: "omp", label: "OMP" }]);
		expect(entry.recentProjects).toHaveLength(1);
		expect(entry.recentProjects[0]).toMatchObject({
			cwd: existingProjectDir,
			runtimes: [
				expect.objectContaining({ runtimeId: "omp", sessionName: "existing review", controlState: "read-only" }),
			],
		});

		const browseResponse = await fetch(`http://127.0.0.1:${port}/api/projects/browse`);
		expect(browseResponse.ok).toBe(true);
		const browse = (await browseResponse.json()) as ProjectBrowseResponse;
		expect(browse.currentPath).toBe(workspaceDir);
		expect(browse.directories.map((directory) => directory.name)).toEqual(["api-server", "client-work", "mobile-app"]);

		const nestedBrowseResponse = await fetch(
			`http://127.0.0.1:${port}/api/projects/browse?path=${encodeURIComponent(parentProjectDir)}`,
		);
		expect(nestedBrowseResponse.ok).toBe(true);
		const nestedBrowse = (await nestedBrowseResponse.json()) as ProjectBrowseResponse;
		expect(nestedBrowse.parentPath).toBe(workspaceDir);

		const browseEscapeResponse = await fetch(
			`http://127.0.0.1:${port}/api/projects/browse?path=${encodeURIComponent(join(workspaceDir, ".."))}`,
		);
		expect(browseEscapeResponse.status).toBe(400);
		expect(await browseEscapeResponse.json()).toMatchObject({
			error: "Requested path is outside configured workspaceDir.",
		});

		const existingOpenResponse = await fetch(`http://127.0.0.1:${port}/api/projects/open`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ runtimeId: "omp", cwd: existingProjectDir }),
		});
		expect(existingOpenResponse.ok).toBe(true);
		const existingLaunch = (await existingOpenResponse.json()) as ProjectLaunchResponse;
		expect(existingLaunch.created).toBe(false);
		expect(existingLaunch.session).toMatchObject({
			sessionFile: existingSessionFile,
			cwd: existingProjectDir,
			controlState: "read-only",
		});
		expect(attachedCwds).toHaveLength(0);

		const unseenOpenResponse = await fetch(`http://127.0.0.1:${port}/api/projects/open`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ runtimeId: "omp", cwd: unseenProjectDir }),
		});
		const unseenLaunch = (await unseenOpenResponse.json()) as ProjectLaunchResponse | { error: string };
		expect(unseenOpenResponse.ok, JSON.stringify(unseenLaunch)).toBe(true);
		if (!("created" in unseenLaunch)) {
			throw new Error(`Expected project launch response, received error: ${unseenLaunch.error}`);
		}
		expect(unseenLaunch.created).toBe(true);
		expect(unseenLaunch.session).toMatchObject({
			cwd: unseenProjectDir,
			controlState: "attached",
			harness: { id: "omp", label: "OMP" },
		});
		expect(attachedCwds).toContain(unseenProjectDir);
		expect(
			server.service.state.sessions.some(
				(session) => session.cwd === unseenProjectDir && session.controlState === "attached",
			),
		).toBe(true);

		const createProjectResponse = await fetch(`http://127.0.0.1:${port}/api/projects/create`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				runtimeId: "omp",
				parentPath: parentProjectDir,
				projectName: "new-dashboard",
			}),
		});
		expect(createProjectResponse.ok).toBe(true);
		const createdLaunch = (await createProjectResponse.json()) as ProjectLaunchResponse;
		const createdProjectDir = join(parentProjectDir, "new-dashboard");
		expect(createdLaunch.created).toBe(true);
		expect(createdLaunch.session).toMatchObject({
			cwd: createdProjectDir,
			controlState: "attached",
		});
		expect((await stat(createdProjectDir)).isDirectory()).toBe(true);

		const duplicateCreateResponse = await fetch(`http://127.0.0.1:${port}/api/projects/create`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				runtimeId: "omp",
				parentPath: parentProjectDir,
				projectName: "new-dashboard",
			}),
		});
		expect(duplicateCreateResponse.status).toBe(409);
		expect(await duplicateCreateResponse.json()).toMatchObject({
			error: `Project directory already exists: ${createdProjectDir}`,
		});
	});

	it("maps missing sessions to 404 and read-only prompts to 409", async () => {
		const dataDir = await makeTempDir("pi-lan-node-errors-data-");
		const agentDir = await makeTempDir("pi-lan-node-errors-agent-");
		cleanup.push(() => removeTempDir(dataDir));
		cleanup.push(() => removeTempDir(agentDir));
		await seedPiSession({
			agentDir,
			cwd: "/tmp/error-project",
			sessionName: "error session",
			assistantText: "Error handling seed.",
		});
		const port = await getFreePort();
		const server = await createNodeServer({
			config: NodeConfigSchema.parse({
				deviceId: "node-errors",
				host: "127.0.0.1",
				port,
				label: "Error Node",
				allowPrivateOnly: false,
				dataDir,
				workspaceDir: dataDir,
				agentDir: agentDir,
				agentCommand: "omp",
				rpcLoadExtensions: false,
				pollIntervalMs: 200,
				terminalHistoryLines: 50,
			}),
		});
		await server.start();
		cleanup.push(() => server.stop());

		await waitFor(() => server.service.state.sessions.length === 1);
		const sessionId = server.service.state.sessions[0]!.sessionInstanceId;

		const missingResponse = await fetch(`http://127.0.0.1:${port}/api/sessions/missing-session`);
		expect(missingResponse.status).toBe(404);
		expect(await missingResponse.json()).toMatchObject({ error: expect.stringContaining("Unknown session") });

		const attachResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/attach`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ confirmTakeover: true }),
			},
		);
		expect(attachResponse.status).toBe(409);
		expect(await attachResponse.json()).toMatchObject({
			error: "Session working directory is unavailable: /tmp/error-project",
		});

		const promptResponse = await fetch(
			`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(sessionId)}/prompt`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ text: "continue", mode: "normal" }),
			},
		);
		expect(promptResponse.status).toBe(409);
		expect(await promptResponse.json()).toMatchObject({
			error: "Session is read-only. Attach it before sending prompts.",
		});
	});

	it("exposes remote restart capability and accepts a confirmed restart request", async () => {
		const dataDir = await makeTempDir("pi-lan-node-restart-data-");
		const agentDir = await makeTempDir("pi-lan-node-restart-agent-");
		cleanup.push(() => removeTempDir(dataDir));
		cleanup.push(() => removeTempDir(agentDir));
		await seedPiSession({
			agentDir,
			cwd: "/tmp/restart-project",
			sessionName: "restart session",
			assistantText: "Restart seed.",
		});
		const port = await getFreePort();
		let restartRequests = 0;
		const server = await createNodeServer({
			config: NodeConfigSchema.parse({
				deviceId: "node-restart",
				host: "127.0.0.1",
				port,
				label: "Restart Node",
				allowPrivateOnly: false,
				dataDir,
				workspaceDir: dataDir,
				agentDir: agentDir,
				agentCommand: "omp",
				rpcLoadExtensions: false,
				pollIntervalMs: 200,
				terminalHistoryLines: 50,
			}),
			lifecycle: {
				canRestart: true,
				async requestRestart() {
					restartRequests += 1;
				},
			},
		});
		await server.start();
		cleanup.push(() => server.stop());

		await waitFor(() => server.service.state.sessions.length === 1);
		const bootstrapResponse = await fetch(`http://127.0.0.1:${port}/api/bootstrap`);
		const bootstrap = (await bootstrapResponse.json()) as { meta: { canRestart?: boolean } };
		expect(bootstrap.meta.canRestart).toBe(true);

		const deniedResponse = await fetch(`http://127.0.0.1:${port}/api/node/restart`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ confirmRestart: false }),
		});
		expect(deniedResponse.status).toBe(409);
		expect(restartRequests).toBe(0);

		const restartResponse = await fetch(`http://127.0.0.1:${port}/api/node/restart`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ confirmRestart: true }),
		});
		expect(restartResponse.status).toBe(202);
		await waitFor(() => restartRequests === 1);
	});

	it("refreshes session snapshots when the session file changes on disk", async () => {
		const dataDir = await makeTempDir("pi-lan-node-scan-data-");
		const agentDir = await makeTempDir("pi-lan-node-scan-agent-");
		cleanup.push(() => removeTempDir(dataDir));
		cleanup.push(() => removeTempDir(agentDir));
		const sessionFile = await seedPiSession({
			agentDir,
			cwd: "/tmp/scan-project",
			sessionName: "scan refresh",
			userText: "Initial disk content.",
			assistantText: "Initial assistant content.",
		});
		const port = await getFreePort();
		const server = await createNodeServer({
			config: NodeConfigSchema.parse({
				deviceId: "node-scan",
				host: "127.0.0.1",
				port,
				label: "Scan Node",
				allowPrivateOnly: false,
				dataDir,
				workspaceDir: dataDir,
				agentDir: agentDir,
				agentCommand: "omp",
				rpcLoadExtensions: false,
				pollIntervalMs: 200,
				terminalHistoryLines: 50,
			}),
		});
		await server.start();
		cleanup.push(() => server.stop());

		await waitFor(() => server.service.state.sessions.length === 1);
		const discovered = server.service.state.sessions[0]!;
		await appendPiSessionMessage({
			agentDir,
			sessionFile,
			role: "assistant",
			text: "Updated from disk after the node started.",
		});
		await waitFor(() => {
			const timeline = server.service.state.timelines[discovered.sessionInstanceId] ?? [];
			return timeline.some((item) => item.text?.includes("Updated from disk after the node started."));
		});
	});
});
