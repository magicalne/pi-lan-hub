import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PI_AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";
async function loadSessionManager() {
	const module = await import("@oh-my-pi/pi-coding-agent/session/session-manager");
	return module.SessionManager;
}

export async function makeTempDir(prefix: string) {
	return mkdtemp(join(tmpdir(), prefix));
}

export async function removeTempDir(path: string) {
	await rm(path, { recursive: true, force: true });
}

export async function getFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			if (!address || typeof address === "string") {
				reject(new Error("No free port available"));
				return;
			}
			const { port } = address;
			server.close((error) => {
				if (error) reject(error);
				else resolve(port);
			});
		});
		server.on("error", reject);
	});
}

export async function waitFor(
	assertion: () => unknown | Promise<unknown>,
	timeoutMs = 10_000,
	intervalMs = 50,
): Promise<void> {
	const started = Date.now();
	while (Date.now() - started < timeoutMs) {
		try {
			const result = await assertion();
			if (result) return;
		} catch {
			// retry
		}
		await new Promise((resolve) => setTimeout(resolve, intervalMs));
	}
	throw new Error("Timed out waiting for condition");
}

export async function withPiAgentDir<T>(agentDir: string, fn: () => Promise<T> | T): Promise<T> {
	const previous = process.env[PI_AGENT_DIR_ENV];
	process.env[PI_AGENT_DIR_ENV] = agentDir;
	await mkdir(join(agentDir, "sessions"), { recursive: true });
	try {
		return await fn();
	} finally {
		if (previous === undefined) {
			delete process.env[PI_AGENT_DIR_ENV];
		} else {
			process.env[PI_AGENT_DIR_ENV] = previous;
		}
	}
}

export async function seedPiSession(options: {
	agentDir: string;
	cwd: string;
	sessionName?: string;
	userText?: string;
	assistantText?: string;
	model?: string;
	thinkingLevel?: string;
}) {
	return withPiAgentDir(options.agentDir, async () => {
		const SessionManager = await loadSessionManager();
		const sessionDir =
			typeof SessionManager.getDefaultSessionDir === "function"
				? SessionManager.getDefaultSessionDir(options.cwd, options.agentDir)
				: join(options.agentDir, "sessions", `--${Buffer.from(options.cwd).toString("base64url")}--`);
		const sessionManager = SessionManager.create(options.cwd, sessionDir);
		const model = options.model ?? "claude-sonnet-4-5";
		const modelRef = model.includes("/") ? model : `anthropic/${model}`;
		const thinkingLevel = options.thinkingLevel ?? "medium";
		sessionManager.appendModelChange(modelRef);
		sessionManager.appendThinkingLevelChange(thinkingLevel);
		if (options.sessionName) {
			await sessionManager.setSessionName(options.sessionName, "user");
		}
		sessionManager.appendMessage({
			role: "user",
			content: options.userText ?? "Hello from a seeded test session.",
			timestamp: Date.now(),
		} as any);
		if (options.assistantText) {
			sessionManager.appendMessage({
				role: "assistant",
				content: [{ type: "text", text: options.assistantText }],
				api: "anthropic-messages",
				provider: "anthropic",
				model,
				usage: {
					input: 1,
					output: 1,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 2,
					cost: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						total: 0,
					},
				},
				stopReason: "stop",
				timestamp: Date.now() + 1,
			} as any);
		}
		await sessionManager.flush();
		const sessionFile = sessionManager.getSessionFile();
		if (!sessionFile) throw new Error("Failed to create session file");
		return sessionFile;
	});
}

export async function appendPiSessionMessage(options: {
	agentDir: string;
	sessionFile: string;
	role?: "user" | "assistant";
	text: string;
}) {
	return withPiAgentDir(options.agentDir, async () => {
		const SessionManager = await loadSessionManager();
		const sessionManager = await SessionManager.open(options.sessionFile);
		if ((options.role ?? "assistant") === "user") {
			sessionManager.appendMessage({
				role: "user",
				content: options.text,
				timestamp: Date.now(),
			} as any);
		} else {
			sessionManager.appendMessage({
				role: "assistant",
				content: [{ type: "text", text: options.text }],
				api: "anthropic-messages",
				provider: "anthropic",
				model: "claude-sonnet-4-5",
				usage: {
					input: 1,
					output: 1,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 2,
					cost: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						total: 0,
					},
				},
				stopReason: "stop",
				timestamp: Date.now(),
			} as any);
		}
		await sessionManager.flush();
	});
}
