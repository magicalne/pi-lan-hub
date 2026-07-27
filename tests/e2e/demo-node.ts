import { rm, utimes } from "node:fs/promises";
import { join } from "node:path";
import type { SessionHelpers } from "@pi-lan-hub/protocol";
import { NodeConfigSchema, ensureDir } from "@pi-lan-hub/shared";
import { createNodeServer } from "../../apps/node/src/server.ts";
import { seedPiSession, waitFor } from "../helpers.ts";

const dataDir = join(process.cwd(), ".tmp", "e2e-node-data");
const harnessRoot = join(process.cwd(), ".tmp", "e2e-node-harnesses");
const ompAgentDir = join(harnessRoot, ".omp", "agent");
const piAgentDir = join(harnessRoot, ".pi", "agent");
const workspaceRoot = "/tmp/e2e";
const mobileProjectDir = join(workspaceRoot, "mobile-app");
const apiProjectDir = join(workspaceRoot, "api-server");
const longProjectDir = join(workspaceRoot, "super-long-project-name-for-mobile-testing");
const freshProjectDir = join(workspaceRoot, "fresh-project");
await rm(dataDir, { recursive: true, force: true });
await rm(harnessRoot, { recursive: true, force: true });
await rm(workspaceRoot, { recursive: true, force: true });
ensureDir(dataDir);
ensureDir(ompAgentDir);
ensureDir(piAgentDir);
ensureDir(workspaceRoot);
ensureDir(mobileProjectDir);
ensureDir(apiProjectDir);
ensureDir(longProjectDir);
ensureDir(freshProjectDir);

const mobileSessionFile = await seedPiSession({
	agentDir: ompAgentDir,
	cwd: mobileProjectDir,
	sessionName: "push-flow",
	userText: "Investigate why push registration fails after reinstall.",
	assistantText: "Initial mobile session seeded.",
});
const apiSessionFile = await seedPiSession({
	agentDir: ompAgentDir,
	cwd: apiProjectDir,
	sessionName: "auth-refactor",
	userText: "Summarize the auth refactor.",
	assistantText: "Seeded auth refactor session.",
});
const piApiSessionFile = await seedPiSession({
	agentDir: piAgentDir,
	cwd: apiProjectDir,
	sessionName: "legacy-review",
	assistantText: "Legacy pi session seeded.",
});
const archivedSessionFile = await seedPiSession({
	agentDir: ompAgentDir,
	cwd: apiProjectDir,
	sessionName: "archive/older-run",
	assistantText: "Archived api-server session.",
});
const longProjectSessionFile = await seedPiSession({
	agentDir: ompAgentDir,
	cwd: longProjectDir,
	sessionName: "mobile polish",
	assistantText: "Long project session.",
});

const oldTimestamp = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
await utimes(archivedSessionFile, oldTimestamp, oldTimestamp);
await utimes(longProjectSessionFile, oldTimestamp, oldTimestamp);

function metrics(branch: string, contextWindow = 200000) {
	return {
		userMessages: 2,
		assistantMessages: 2,
		toolExecutions: 1,
		totalMessages: 5,
		inputTokens: 335000,
		outputTokens: 31000,
		cacheReadTokens: 2400000,
		cacheWriteTokens: 0,
		totalTokens: 2766000,
		estimatedCostUsd: 0,
		contextTokens: 114000,
		contextWindow,
		contextPercent: (114000 / contextWindow) * 100,
		contextRemaining: contextWindow - 114000,
		gitBranch: branch,
	};
}

let restartRequests = 0;

const server = await createNodeServer({
	config: NodeConfigSchema.parse({
		deviceId: "demo-node",
		host: "127.0.0.1",
		port: 18447,
		label: "Demo Mac",
		allowPrivateOnly: false,
		dataDir,
		workspaceDir: workspaceRoot,
		agentDir: ompAgentDir,
		agentCommand: "omp",
		webDistDir: join(process.cwd(), "apps/web/dist"),
		rpcLoadExtensions: false,
		pollIntervalMs: 10_000,
		terminalHistoryLines: 50,
	}),
	lifecycle: {
		canRestart: true,
		async requestRestart() {
			restartRequests += 1;
			console.log(`demo restart request ${restartRequests}`);
		},
	},
	serviceDependencies: {
		readGitBranch: async (cwd) => {
			if (cwd.includes("mobile-app")) return "main";
			if (cwd.includes("api-server")) return "feature/refactor-auth";
			return "design/mobile-shell";
		},
		createSessionController: async (options) => {
			const branch = options.cwd.includes("mobile-app") ? "main" : "feature/refactor-auth";
			let overlay = {
				agentRuntimeId: `rpc::${options.sessionFile}`,
				sessionFile: options.sessionFile,
				model: options.cwd.includes("mobile-app") ? "github-copilot/gpt-5.4" : "anthropic/claude-sonnet-4-5",
				thinkingLevel: options.cwd.includes("mobile-app") ? "high" : "medium",
				isStreaming: false,
				queueSteerCount: 0,
				queueFollowUpCount: 0,
				queueStateSource: "authoritative" as const,
				lastEventAt: Date.now(),
				warnings: [] as string[],
				metrics: metrics(branch, options.cwd.includes("mobile-app") ? 400000 : 200000),
			};
			return {
				getOverlay: () => overlay,
				async getHelpers(): Promise<SessionHelpers> {
					const thinkingLevels: SessionHelpers["thinkingLevels"] =
						overlay.model === "github-copilot/gpt-5.4"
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
								provider: "github-copilot",
								modelId: "gpt-5.4",
								label: "GPT-5.4",
								contextWindow: 400000,
								reasoning: true,
								selected: overlay.model === "github-copilot/gpt-5.4",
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
						slashCommands: [
							{ name: "review", description: "Review current changes", insertText: "/review " },
							{ name: "plan", description: "Create a focused plan", insertText: "/plan " },
						],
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
					if (text.includes("Trigger prompt failure")) {
						return { success: false, error: "Demo node rejected the prompt." };
					}
					const messageId = `assistant:${Date.now()}`;
					overlay = {
						...overlay,
						isStreaming: true,
						queueFollowUpCount: mode === "followUp" ? 1 : 0,
						lastEventAt: Date.now(),
					};
					options.onState(overlay);
					options.onEvent({
						kind: "message.start",
						ts: Date.now(),
						messageId,
						role: "assistant",
						text: `Working on: ${text}`,
					});
					options.onEvent({
						kind: "message.delta",
						ts: Date.now(),
						messageId,
						delta: `Working on: ${text}`,
						text: `Working on: ${text}`,
					});
					return { success: true };
				},
				async runNativeCommand(command, args) {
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
					overlay = {
						...overlay,
						isStreaming: false,
						queueFollowUpCount: 0,
						lastEventAt: Date.now(),
					};
					options.onState(overlay);
					options.onEvent({
						kind: "note",
						ts: Date.now(),
						noteType: "status",
						level: "warning",
						text: "Abort handled by demo controller.",
					});
					return { success: true };
				},
				async setModel(provider, modelId) {
					overlay = {
						...overlay,
						model: `${provider}/${modelId}`,
						lastEventAt: Date.now(),
						metrics: metrics(branch, provider === "github-copilot" ? 400000 : 200000),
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
await waitFor(() => server.service.state.sessions.length === 5);
const now = Date.now();
for (const session of server.service.state.sessions) {
	if (session.sessionFile === mobileSessionFile) {
		session.createdAt = now - 7_200_000;
		session.modifiedAt = now - 2_000;
		session.lastEventAt = now - 2_000;
		session.metrics.gitBranch = "main";
	}
	if (session.sessionFile === apiSessionFile) {
		session.createdAt = now - 14_400_000;
		session.modifiedAt = now - 60_000;
		session.lastEventAt = now - 60_000;
		session.metrics.gitBranch = "feature/refactor-auth";
	}
	if (session.sessionFile === piApiSessionFile) {
		session.createdAt = now - 21_600_000;
		session.modifiedAt = now - 120_000;
		session.lastEventAt = now - 120_000;
		session.metrics.gitBranch = "feature/refactor-auth";
	}
	if (session.sessionFile === longProjectSessionFile) {
		session.createdAt = now - 172_800_000;
		session.modifiedAt = now - 172_800_000;
		session.lastEventAt = now - 172_800_000;
		session.metrics.gitBranch = "design/mobile-shell";
	}
	if (session.sessionFile === archivedSessionFile) {
		session.createdAt = now - 259_200_000;
		session.modifiedAt = now - 259_200_000;
		session.lastEventAt = now - 259_200_000;
		session.metrics.gitBranch = "feature/refactor-auth";
	}
}
const mobileSession = server.service.state.sessions.find((session) => session.sessionFile === mobileSessionFile);
if (!mobileSession) throw new Error("Mobile demo session was not discovered.");
await server.service.attachSession(mobileSession.sessionInstanceId, true);
await waitFor(
	() =>
		server.service.state.sessions.find((session) => session.sessionInstanceId === mobileSession.sessionInstanceId)
			?.controlState === "attached",
);
await server.service.issuePrompt(mobileSession.sessionInstanceId, "normal", "Investigate the reinstall flow.");
for (const session of server.service.state.sessions) {
	if (session.sessionFile === mobileSessionFile) {
		session.createdAt = now - 7_200_000;
		session.modifiedAt = now - 2_000;
		session.lastEventAt = now - 1_000;
	}
	if (session.sessionFile === apiSessionFile) {
		session.createdAt = now - 14_400_000;
		session.modifiedAt = now - 60_000;
		session.lastEventAt = now - 60_000;
	}
	if (session.sessionFile === piApiSessionFile) {
		session.createdAt = now - 21_600_000;
		session.modifiedAt = now - 120_000;
		session.lastEventAt = now - 120_000;
	}
	if (session.sessionFile === longProjectSessionFile) {
		session.createdAt = now - 172_800_000;
		session.modifiedAt = now - 172_800_000;
		session.lastEventAt = now - 172_800_000;
	}
	if (session.sessionFile === archivedSessionFile) {
		session.createdAt = now - 259_200_000;
		session.modifiedAt = now - 259_200_000;
		session.lastEventAt = now - 259_200_000;
	}
}

console.log("demo node ready on http://127.0.0.1:18447");

const shutdown = async () => {
	await server.stop();
	process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await new Promise(() => undefined);
