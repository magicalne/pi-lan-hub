import { rm, utimes } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import type { SessionHelpers } from "@pi-lan-hub/protocol";
import { ensureDir } from "@pi-lan-hub/shared";
import { createNodeServer } from "../../apps/node/src/server.ts";
import { seedPiSession, waitFor } from "../helpers.ts";

const dataDir = join(process.cwd(), ".tmp", "e2e-node-data");
const agentDir = join(process.cwd(), ".tmp", "e2e-node-agent");
await rm(dataDir, { recursive: true, force: true });
await rm(agentDir, { recursive: true, force: true });
ensureDir(dataDir);
ensureDir(agentDir);

const mobileSessionFile = await seedPiSession({
	agentDir,
	cwd: "/tmp/e2e/mobile-app",
	sessionName: "push-flow",
	userText: "Investigate why push registration fails after reinstall.",
	assistantText: "Initial mobile session seeded.",
});
await seedPiSession({
	agentDir,
	cwd: "/tmp/e2e/api-server",
	sessionName: "auth-refactor",
	userText: "Summarize the auth refactor.",
	assistantText: "Seeded auth refactor session.",
});
const archivedSessionFile = await seedPiSession({
	agentDir,
	cwd: "/tmp/e2e/api-server",
	sessionName: "archive/older-run",
	assistantText: "Archived api-server session.",
});
const longProjectSessionFile = await seedPiSession({
	agentDir,
	cwd: "/tmp/e2e/super-long-project-name-for-mobile-testing",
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

// Fake dictation server so the demo can exercise the mic button in e2e.
const dictationServer = createServer((req, res) => {
	if (!req.url) {
		res.statusCode = 404;
		res.end();
		return;
	}
	if (req.method === "GET" && req.url.startsWith("/health")) {
		res.setHeader("content-type", "application/json");
		res.end(JSON.stringify({ ok: true, service: "dictation" }));
		return;
	}
	if (req.method === "POST" && req.url.startsWith("/transcribe")) {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", () => {
			const bytes = Buffer.concat(chunks).length;
			res.setHeader("content-type", "application/json");
			res.end(
				JSON.stringify({
					ok: true,
					result: {
						raw_text: "hello from the demo dictation stub",
						corrected_text: "Hello from the demo dictation stub.",
						language: "English",
						duration_ms: 1200,
						bytes,
					},
				}),
			);
		});
		return;
	}
	res.statusCode = 404;
	res.end();
});
await new Promise<void>((resolve) => dictationServer.listen(0, "127.0.0.1", resolve));
const dictationAddr = dictationServer.address();
const dictationPort = typeof dictationAddr === "object" && dictationAddr ? dictationAddr.port : 0;
const dictationUrl = `http://127.0.0.1:${dictationPort}`;

const server = await createNodeServer({
	config: {
		deviceId: "demo-node",
		host: "127.0.0.1",
		port: 18447,
		label: "Demo Mac",
		allowPrivateOnly: false,
		dataDir,
		piAgentDir: agentDir,
		webDistDir: join(process.cwd(), "apps/web/dist"),
		rpcLoadExtensions: false,
		pollIntervalMs: 10_000,
		terminalHistoryLines: 50,
		stt: {
			enabled: true,
			provider: "dictation",
			dictation: {
				baseUrl: dictationUrl,
				token: null,
				requestTimeoutMs: 10_000,
				healthTtlMs: 1_000,
				maxBytes: 5_242_880,
				maxDurationSec: 60,
			},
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
						nativeCommands: [
							{
								name: "new",
								description: "Start a fresh pi session",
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
				async dispose() {},
			};
		},
	},
});

await server.start();
await waitFor(() => server.service.state.sessions.length === 4);
const now = Date.now();
for (const session of server.service.state.sessions) {
	if (session.sessionFile === mobileSessionFile) {
		session.createdAt = now - 7_200_000;
		session.modifiedAt = now - 2_000;
		session.lastEventAt = now - 2_000;
		session.metrics.gitBranch = "main";
	}
	if (session.cwd.includes("/tmp/e2e/api-server") && session.sessionName === "auth-refactor") {
		session.createdAt = now - 14_400_000;
		session.modifiedAt = now - 60_000;
		session.lastEventAt = now - 60_000;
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
	if (session.cwd.includes("/tmp/e2e/api-server") && session.sessionName === "auth-refactor") {
		session.createdAt = now - 14_400_000;
		session.modifiedAt = now - 60_000;
		session.lastEventAt = now - 60_000;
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
	dictationServer.close();
	process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await new Promise(() => undefined);
