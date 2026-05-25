import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type {
	NativePiCommandName,
	NormalizedSessionEvent,
	PromptMode,
	SessionHelpers,
	SessionMetrics,
	ThinkingLevel,
} from "@pi-lan-hub/protocol";
import { getSupportedThinkingLevels } from "@pi-lan-hub/shared";
import { helperModelOptions as buildHelperModelOptions } from "./model-helper-options.ts";
import { NATIVE_PI_COMMANDS, nativePiCommandForName } from "./native-commands.ts";
import type { SessionControllerOverlay } from "./session-catalog.ts";
import { textFromAgentMessage, thinkingFromAgentMessage } from "./session-catalog.ts";

export { helperModelOptions } from "./model-helper-options.ts";

type CommandResult = {
	success: boolean;
	error?: string;
	payload?: unknown;
};

export type CreateRpcSessionControllerOptions = {
	sessionFile: string;
	cwd: string;
	agentDir?: string;
	loadExtensions?: boolean;
	agentCommand?: string;
	onEvent: (event: NormalizedSessionEvent) => void;
	onState: (overlay: SessionControllerOverlay) => void;
};

type RuntimeSettings = {
	get(path: "enabledModels"): string[];
	getModelRole(role: string): string | undefined;
	getAgentDir(): string;
	cloneForCwd(cwd: string): Promise<RuntimeSettings>;
};

export interface AttachedSessionController {
	getOverlay(): SessionControllerOverlay;
	getHelpers(): Promise<SessionHelpers>;
	prompt(mode: PromptMode, text: string): Promise<CommandResult>;
	runNativeCommand(command: NativePiCommandName, args: string): Promise<CommandResult>;
	abort(): Promise<CommandResult>;
	setModel(provider: string, modelId: string): Promise<CommandResult>;
	setThinkingLevel(level: ThinkingLevel): Promise<CommandResult>;
	dispose(): Promise<void>;
}

type RpcCommand = Record<string, unknown> & { type: string; id?: string };
type RpcResponse = {
	id?: string;
	type: "response";
	command: string;
	success: boolean;
	data?: unknown;
	error?: string;
};

type RpcState = {
	model?: RpcModel | null;
	thinkingLevel?: string;
	isStreaming?: boolean;
	isCompacting?: boolean;
	sessionFile?: string;
	sessionId?: string;
	sessionName?: string;
	pendingMessageCount?: number;
};

type RpcModel = {
	provider?: string;
	id?: string;
	name?: string;
	contextWindow?: number;
	reasoning?: boolean;
	thinkingLevelMap?: Partial<Record<ThinkingLevel, string | null>>;
};

type RpcStats = {
	userMessages?: number;
	assistantMessages?: number;
	toolCalls?: number;
	toolResults?: number;
	totalMessages?: number;
	tokens?: {
		input?: number;
		output?: number;
		cacheRead?: number;
		cacheWrite?: number;
		total?: number;
	};
	cost?: number;
	contextUsage?: { tokens?: number | null; contextWindow?: number; percent?: number | null };
};

type RpcCommandList = {
	commands?: Array<{
		name?: string;
		description?: string;
		source?: string;
	}>;
};

type RpcModelList = {
	models?: RpcModel[];
};

type PendingRequest = {
	resolve: (response: RpcResponse) => void;
	reject: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
};

const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
const LONG_COMMAND_TIMEOUT_MS = 10 * 60_000;
const PI_AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";

function modelReference(model?: { provider?: string; id?: string } | null) {
	return model?.provider && model.id ? `${model.provider}/${model.id}` : undefined;
}

function modelName(model?: { provider?: string; id?: string } | null) {
	return modelReference(model);
}

function prependCommandDirToPath(existing: string | undefined, command?: string): string | undefined {
	if (!command || (!command.includes("/") && !command.includes("\\"))) return existing;
	const commandDir = dirname(command);
	if (!commandDir || commandDir === ".") return existing;
	if (!existing || existing.length === 0) return commandDir;
	const parts = existing.split(delimiter);
	if (parts.includes(commandDir)) return existing;
	return `${commandDir}${delimiter}${existing}`;
}
function pathEnvKey(env: NodeJS.ProcessEnv): string {
	return Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
}

type SpawnCommand = {
	command: string;
	args: string[];
};

function readShebang(commandPath: string): string | undefined {
	let fd: number | undefined;
	try {
		fd = openSync(commandPath, "r");
		const buffer = Buffer.alloc(256);
		const bytesRead = readSync(fd, buffer, 0, buffer.length, 0);
		const prefix = buffer.toString("utf8", 0, bytesRead);
		if (!prefix.startsWith("#!")) return undefined;
		const newlineIndex = prefix.indexOf("\n");
		const line = (newlineIndex === -1 ? prefix : prefix.slice(0, newlineIndex)).replace(/\r$/, "");
		return line.slice(2).trim();
	} catch {
		return undefined;
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}

function parseShebangCommand(shebang: string): SpawnCommand | undefined {
	const parts = shebang.split(/\s+/).filter(Boolean);
	if (parts.length === 0) return undefined;
	if (parts[0] === "/usr/bin/env") {
		const envArgs = parts[1] === "-S" ? parts.slice(2) : parts.slice(1);
		const command = envArgs[0];
		if (!command) return undefined;
		return { command, args: envArgs.slice(1) };
	}
	const command = parts[0];
	if (!command) return undefined;
	return { command, args: parts.slice(1) };
}

function resolveExecutableInPath(command: string, pathValue: string | undefined): string | undefined {
	if (!pathValue) return undefined;
	for (const dir of pathValue.split(delimiter)) {
		if (!dir) continue;
		const candidate = join(dir, command);
		if (existsSync(candidate)) return candidate;
	}
	return undefined;
}

function resolveInterpreterCommand(command: string, env: NodeJS.ProcessEnv): string | undefined {
	if (command.includes("/") || command.includes("\\")) {
		return existsSync(command) ? command : undefined;
	}
	const fromPath = resolveExecutableInPath(command, env[pathEnvKey(env)]);
	if (fromPath) return fromPath;
	if (command === "bun") {
		const fallbackCandidates = [
			env.BUN_INSTALL ? join(env.BUN_INSTALL, "bin", "bun") : undefined,
			join(homedir(), ".bun", "bin", "bun"),
			"/opt/homebrew/bin/bun",
			"/usr/local/bin/bun",
		].filter((candidate): candidate is string => Boolean(candidate));
		return fallbackCandidates.find((candidate) => existsSync(candidate));
	}
	return undefined;
}

function resolveSpawnCommand(command: string, args: string[], env: NodeJS.ProcessEnv): SpawnCommand {
	if (!command.includes("/") && !command.includes("\\")) {
		return { command, args };
	}
	let resolvedCommand = command;
	try {
		resolvedCommand = realpathSync(command);
	} catch {
		return { command, args };
	}
	const shebang = readShebang(resolvedCommand);
	if (!shebang) {
		return { command, args };
	}
	const interpreter = parseShebangCommand(shebang);
	if (!interpreter) {
		return { command, args };
	}
	const interpreterCommand = resolveInterpreterCommand(interpreter.command, env);
	if (!interpreterCommand) {
		throw new Error(
			`Unable to resolve ${interpreter.command} for ${command}. Ensure the runtime interpreter is installed and on PATH.`,
		);
	}
	return {
		command: interpreterCommand,
		args: [...interpreter.args, resolvedCommand, ...args],
	};
}

function defaultModelConfig(settings: Pick<RuntimeSettings, "getModelRole">) {
	const modelRef = settings.getModelRole("default");
	if (!modelRef) return {};
	const slashIndex = modelRef.indexOf("/");
	if (slashIndex === -1) return {};
	const defaultProvider = modelRef.slice(0, slashIndex).trim();
	const defaultModel = modelRef.slice(slashIndex + 1).trim();
	if (!defaultProvider || !defaultModel) return {};
	return { defaultProvider, defaultModel };
}

function resolveThinkingModel(models: RpcModel[], currentModel?: RpcModel | null): RpcModel | undefined {
	if (!currentModel?.provider || !currentModel.id) return currentModel ?? undefined;
	return (
		models.find((model) => model.provider === currentModel.provider && model.id === currentModel.id) ?? currentModel
	);
}

function messageKey(message: { role?: string; timestamp?: number; responseId?: string; toolCallId?: string }) {
	return [message.role, message.responseId, message.toolCallId, message.timestamp].filter(Boolean).join(":");
}

function fallbackMessageId(message: { role?: string; timestamp?: number; responseId?: string; toolCallId?: string }) {
	if (message.role === "assistant") {
		return `assistant:${message.responseId ?? message.timestamp ?? crypto.randomUUID()}`;
	}
	if (message.role === "toolResult") {
		return `tool:${message.toolCallId ?? message.timestamp ?? crypto.randomUUID()}`;
	}
	return `user:${message.timestamp ?? crypto.randomUUID()}`;
}

function flattenToolText(result: unknown): string | undefined {
	if (!result || typeof result !== "object") return undefined;
	const maybe = result as { content?: Array<{ type?: string; text?: string }> };
	if (!Array.isArray(maybe.content)) return undefined;
	return maybe.content
		.filter((item) => item?.type === "text")
		.map((item) => item?.text ?? "")
		.join("\n");
}

export function statsToMetrics(stats: RpcStats | undefined): SessionMetrics {
	const contextUsage = stats?.contextUsage;
	const contextTokens = contextUsage?.tokens ?? null;
	const contextWindow = contextUsage?.contextWindow ?? null;
	return {
		userMessages: stats?.userMessages ?? 0,
		assistantMessages: stats?.assistantMessages ?? 0,
		toolExecutions: stats?.toolResults ?? stats?.toolCalls ?? 0,
		totalMessages: stats?.totalMessages ?? 0,
		inputTokens: stats?.tokens?.input ?? 0,
		outputTokens: stats?.tokens?.output ?? 0,
		cacheReadTokens: stats?.tokens?.cacheRead ?? 0,
		cacheWriteTokens: stats?.tokens?.cacheWrite ?? 0,
		totalTokens: stats?.tokens?.total ?? 0,
		estimatedCostUsd: stats?.cost ?? 0,
		contextTokens,
		contextWindow,
		contextPercent: contextUsage?.percent ?? null,
		contextRemaining:
			contextTokens != null && contextWindow != null ? Math.max(0, contextWindow - contextTokens) : null,
	};
}

function requireNoArgs(command: NativePiCommandName, args: string): string | undefined {
	return args.trim() ? `/${command} does not accept arguments in the browser.` : undefined;
}

function requireArgs(command: NativePiCommandName, args: string, hint: string): string | undefined {
	return args.trim() ? undefined : `/${command} requires ${hint}.`;
}

function sessionInfoText(state: RpcState, metrics: SessionMetrics): string {
	const lines = [
		`Session: ${state.sessionName ?? state.sessionId ?? "unnamed"}`,
		state.sessionFile ? `File: ${state.sessionFile}` : undefined,
		modelReference(state.model) ? `Model: ${modelReference(state.model)}` : undefined,
		state.thinkingLevel ? `Thinking: ${state.thinkingLevel}` : undefined,
		`Streaming: ${state.isStreaming ? "yes" : "no"}`,
		`Pending: ${state.pendingMessageCount ?? 0}`,
		`Messages: ${metrics.totalMessages}`,
		`Tokens: ${metrics.totalTokens}`,
		metrics.contextWindow
			? `Context: ${metrics.contextTokens ?? "unknown"}/${metrics.contextWindow}${
					metrics.contextPercent == null ? "" : ` (${metrics.contextPercent.toFixed(1)}%)`
				}`
			: undefined,
	].filter(Boolean);
	return lines.join("\n");
}

class RpcLineReader {
	private readonly decoder = new StringDecoder("utf8");
	private buffer = "";

	constructor(private readonly onLine: (line: string) => void) {}

	push(chunk: Buffer | string) {
		this.buffer += typeof chunk === "string" ? chunk : this.decoder.write(chunk);
		this.drainLines();
	}

	end() {
		this.buffer += this.decoder.end();
		if (this.buffer.length > 0) {
			const line = this.buffer.endsWith("\r") ? this.buffer.slice(0, -1) : this.buffer;
			this.buffer = "";
			this.onLine(line);
		}
	}

	private drainLines() {
		while (true) {
			const newlineIndex = this.buffer.indexOf("\n");
			if (newlineIndex === -1) break;
			let line = this.buffer.slice(0, newlineIndex);
			this.buffer = this.buffer.slice(newlineIndex + 1);
			if (line.endsWith("\r")) line = line.slice(0, -1);
			if (line.trim()) this.onLine(line);
		}
	}
}

class RpcSessionController implements AttachedSessionController {
	private readonly process: ChildProcessWithoutNullStreams;
	private readonly pending = new Map<string, PendingRequest>();
	private readonly messageIds = new Map<string, string>();
	private queueSteerCount = 0;
	private queueFollowUpCount = 0;
	private lastEventAt = Date.now();
	private warnings: string[] = [];
	private disposed = false;
	private stderrTail = "";
	private currentState: RpcState = { isStreaming: false };
	private metrics: SessionMetrics = statsToMetrics(undefined);

	private constructor(
		private readonly runtimeId: string,
		process: ChildProcessWithoutNullStreams,
		private readonly onEvent: (event: NormalizedSessionEvent) => void,
		private readonly onState: (overlay: SessionControllerOverlay) => void,
		private readonly settings: RuntimeSettings,
	) {
		this.process = process;
		const stdoutReader = new RpcLineReader((line) => this.handleLine(line));
		this.process.stdout.on("data", (chunk) => stdoutReader.push(chunk));
		this.process.stdout.on("end", () => stdoutReader.end());
		this.process.stderr.on("data", (chunk) => {
			this.stderrTail = `${this.stderrTail}${String(chunk)}`.slice(-4000);
		});
		this.process.on("error", (error) => this.handleExit(error));
		this.process.on("exit", (code, signal) => this.handleExit(undefined, code, signal));
	}

	static async create(options: CreateRpcSessionControllerOptions): Promise<AttachedSessionController> {
		const args = ["--mode", "rpc", "--session", options.sessionFile];
		if (options.loadExtensions === false) {
			args.push("--no-extensions");
		}
		const env = { ...process.env };
		if (options.agentDir) {
			env[PI_AGENT_DIR_ENV] = options.agentDir;
		}
		const pathKey = pathEnvKey(env);
		env[pathKey] = prependCommandDirToPath(env[pathKey], options.agentCommand);
		const launch = resolveSpawnCommand(options.agentCommand ?? "omp", args, env);
		let child: ChildProcessWithoutNullStreams;
		try {
			child = spawn(launch.command, launch.args, {
				cwd: options.cwd,
				env,
				stdio: ["pipe", "pipe", "pipe"],
			});
		} catch (error) {
			throw new Error(
				`Failed to spawn agent runtime ${launch.command}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		const { Settings } = await import("@oh-my-pi/pi-coding-agent/config/settings");
		const baseSettings = await Settings.init({ cwd: options.cwd, agentDir: options.agentDir });
		if (options.agentDir && baseSettings.getAgentDir() !== options.agentDir) {
			throw new Error("Node process already initialized with a different agentDir.");
		}
		const settings = await baseSettings.cloneForCwd(options.cwd);
		const controller = new RpcSessionController(
			`rpc::${options.sessionFile}`,
			child,
			options.onEvent,
			options.onState,
			settings,
		);
		await controller.refreshOverlay();
		controller.emitState();
		controller.onEvent({
			kind: "note",
			ts: Date.now(),
			noteType: "status",
			level: "info",
			text: "Session attached through agent RPC mode.",
		});
		return controller;
	}

	getOverlay(): SessionControllerOverlay {
		return {
			agentRuntimeId: this.currentState.sessionFile ? `rpc::${this.currentState.sessionFile}` : this.runtimeId,
			sessionFile: this.currentState.sessionFile,
			sessionId: this.currentState.sessionId,
			sessionName: this.currentState.sessionName,
			model: modelName(this.currentState.model),
			thinkingLevel: this.currentState.thinkingLevel,
			isStreaming: this.currentState.isStreaming ?? false,
			queueSteerCount: this.queueSteerCount,
			queueFollowUpCount: this.queueFollowUpCount,
			queueStateSource: "authoritative",
			lastEventAt: this.lastEventAt,
			warnings: [...this.warnings],
			metrics: this.metrics,
		};
	}

	private emitState() {
		this.onState(this.getOverlay());
	}

	private pushWarning(message: string) {
		this.warnings = Array.from(new Set([...this.warnings, message])).slice(-5);
		this.onEvent({
			kind: "note",
			ts: Date.now(),
			noteType: "status",
			level: "warning",
			text: message,
		});
		this.emitState();
	}

	private request<T = unknown>(
		command: { type: string } & Record<string, unknown>,
		timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS,
	): Promise<T> {
		if (this.disposed) {
			return Promise.reject(new Error("RPC session is detached."));
		}
		if (!this.process.stdin.writable) {
			return Promise.reject(new Error("RPC session stdin is closed."));
		}
		const id = crypto.randomUUID();
		const payload: RpcCommand = { ...command, id };
		return new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`Timed out waiting for pi RPC response to ${command.type}.`));
			}, timeoutMs);
			this.pending.set(id, {
				resolve: (response) => {
					clearTimeout(timer);
					if (!response.success) {
						reject(new Error(response.error ?? `pi RPC ${response.command} failed.`));
						return;
					}
					resolve(response.data as T);
				},
				reject: (error) => {
					clearTimeout(timer);
					reject(error);
				},
				timer,
			});
			this.process.stdin.write(`${JSON.stringify(payload)}\n`, (error) => {
				if (!error) return;
				const pending = this.pending.get(id);
				this.pending.delete(id);
				pending?.reject(error);
			});
		});
	}

	private async refreshOverlay() {
		const [state, stats] = await Promise.all([
			this.request<RpcState>({ type: "get_state" }),
			this.request<RpcStats>({ type: "get_session_stats" }).catch(() => undefined),
		]);
		this.currentState = state;
		this.metrics = statsToMetrics(stats);
		this.lastEventAt = Date.now();
	}

	private refreshOverlaySoon() {
		void this.refreshOverlay()
			.then(() => this.emitState())
			.catch((error) => this.pushWarning(`Failed to refresh pi RPC state: ${error.message}`));
	}

	private rememberMessageId(message: { role?: string; timestamp?: number; responseId?: string; toolCallId?: string }) {
		const key = messageKey(message);
		if (key) {
			const existing = this.messageIds.get(key);
			if (existing) return existing;
			const next = fallbackMessageId(message);
			this.messageIds.set(key, next);
			return next;
		}
		return fallbackMessageId(message);
	}

	private handleLine(line: string) {
		let event: unknown;
		try {
			event = JSON.parse(line);
		} catch (error) {
			this.pushWarning(`Failed to parse pi RPC output: ${error instanceof Error ? error.message : String(error)}`);
			return;
		}

		if (!event || typeof event !== "object") return;
		const typed = event as { type?: string; id?: string };
		if (typed.type === "response") {
			const response = typed as RpcResponse;
			if (response.id) {
				const pending = this.pending.get(response.id);
				if (pending) {
					this.pending.delete(response.id);
					pending.resolve(response);
				}
			}
			return;
		}

		this.handleRpcEvent(event as Record<string, unknown>);
	}

	private handleRpcEvent(event: Record<string, unknown>) {
		this.lastEventAt = Date.now();
		switch (event.type) {
			case "agent_start":
				this.currentState = { ...this.currentState, isStreaming: true };
				this.emitState();
				break;
			case "agent_end":
				this.currentState = { ...this.currentState, isStreaming: false };
				this.refreshOverlaySoon();
				break;
			case "queue_update": {
				const steering = Array.isArray(event.steering) ? event.steering : [];
				const followUp = Array.isArray(event.followUp) ? event.followUp : [];
				this.queueSteerCount = steering.length;
				this.queueFollowUpCount = followUp.length;
				this.emitState();
				break;
			}
			case "message_start": {
				const message = event.message as {
					role?: string;
					timestamp?: number;
					responseId?: string;
					toolCallId?: string;
				};
				if (!message || message.role === "toolResult") break;
				this.onEvent({
					kind: "message.start",
					ts: Date.now(),
					messageId: this.rememberMessageId(message),
					role: message.role === "assistant" ? "assistant" : "user",
					text: textFromAgentMessage(message as never),
					thinking: thinkingFromAgentMessage(message as never) || undefined,
				});
				break;
			}
			case "message_update": {
				const message = event.message as {
					role?: string;
					timestamp?: number;
					responseId?: string;
					toolCallId?: string;
				};
				const assistantMessageEvent = event.assistantMessageEvent as { type?: string; delta?: string };
				if (!message || assistantMessageEvent?.type !== "text_delta") break;
				this.onEvent({
					kind: "message.delta",
					ts: Date.now(),
					messageId: this.rememberMessageId(message),
					delta: assistantMessageEvent.delta ?? "",
					text: textFromAgentMessage(message as never),
					thinking: thinkingFromAgentMessage(message as never) || undefined,
				});
				break;
			}
			case "message_end": {
				const message = event.message as {
					role?: string;
					timestamp?: number;
					responseId?: string;
					stopReason?: string;
				};
				if (!message || message.role === "toolResult") break;
				this.onEvent({
					kind: "message.end",
					ts: Date.now(),
					messageId: this.rememberMessageId(message),
					text: textFromAgentMessage(message as never),
					thinking: thinkingFromAgentMessage(message as never) || undefined,
					status: message.role === "assistant" && message.stopReason === "error" ? "error" : "done",
				});
				break;
			}
			case "tool_execution_start":
				this.onEvent({
					kind: "tool.start",
					ts: Date.now(),
					toolCallId: String(event.toolCallId),
					toolName: String(event.toolName),
					args: event.args,
				});
				break;
			case "tool_execution_update":
				this.onEvent({
					kind: "tool.update",
					ts: Date.now(),
					toolCallId: String(event.toolCallId),
					toolName: String(event.toolName),
					partialText: flattenToolText(event.partialResult),
					partialResult: event.partialResult,
				});
				break;
			case "tool_execution_end":
				this.onEvent({
					kind: "tool.end",
					ts: Date.now(),
					toolCallId: String(event.toolCallId),
					toolName: String(event.toolName),
					resultText: flattenToolText(event.result),
					result: event.result,
					isError: Boolean(event.isError),
				});
				break;
			case "compaction_start":
				this.onEvent({
					kind: "note",
					ts: Date.now(),
					noteType: "status",
					level: "info",
					text: `Compaction started (${String(event.reason ?? "manual")}).`,
				});
				break;
			case "compaction_end":
				this.onEvent({
					kind: "note",
					ts: Date.now(),
					noteType: "status",
					level: event.errorMessage ? "error" : event.aborted ? "warning" : "info",
					text: event.errorMessage
						? `Compaction failed: ${String(event.errorMessage)}`
						: event.aborted
							? "Compaction aborted."
							: "Compaction completed.",
				});
				this.refreshOverlaySoon();
				break;
			case "auto_retry_start":
				this.onEvent({
					kind: "note",
					ts: Date.now(),
					noteType: "status",
					level: "warning",
					text: `pi auto-retry ${String(event.attempt)}/${String(event.maxAttempts)} after ${String(event.delayMs)}ms: ${String(event.errorMessage ?? "transient error")}`,
				});
				break;
			case "auto_retry_end":
				this.onEvent({
					kind: "note",
					ts: Date.now(),
					noteType: "status",
					level: event.success ? "info" : "error",
					text: event.success
						? "pi auto-retry succeeded."
						: `pi auto-retry failed: ${String(event.finalError ?? "unknown error")}`,
				});
				break;
			case "extension_error":
				this.onEvent({
					kind: "note",
					ts: Date.now(),
					noteType: "system",
					level: "error",
					text: `Extension error${event.extensionPath ? ` in ${String(event.extensionPath)}` : ""}: ${String(event.error ?? "unknown error")}`,
				});
				break;
			case "extension_ui_request":
				this.onEvent({
					kind: "note",
					ts: Date.now(),
					noteType: "system",
					level: "warning",
					text: `Extension UI request (${String(event.method ?? "dialog")}) received. Browser dialog support is not implemented yet.`,
				});
				break;
			default:
				break;
		}
	}

	private handleExit(error?: Error, code?: number | null, signal?: NodeJS.Signals | null) {
		if (this.disposed && !error) return;
		const detail =
			error?.message ?? `pi RPC exited${code == null ? "" : ` with code ${code}`}${signal ? ` (${signal})` : ""}`;
		for (const [id, pending] of this.pending) {
			clearTimeout(pending.timer);
			pending.reject(new Error(`${detail}${this.stderrTail ? `\n${this.stderrTail}` : ""}`));
			this.pending.delete(id);
		}
		this.currentState = { ...this.currentState, isStreaming: false };
		this.warnings = Array.from(new Set([...this.warnings, detail])).slice(-5);
		this.onEvent({ kind: "session.shutdown", ts: Date.now() });
		this.emitState();
	}

	async getHelpers(): Promise<SessionHelpers> {
		const warnOnce = (message: string) => {
			if (!this.warnings.includes(message)) {
				this.pushWarning(message);
			}
		};
		const state = await this.request<RpcState>({ type: "get_state" });
		this.currentState = { ...this.currentState, ...state };
		const [modelListResult, commandListResult] = await Promise.allSettled([
			this.request<RpcModelList>({ type: "get_available_models" }),
			this.request<RpcCommandList>({ type: "get_commands" }, 2_000),
		]);
		if (modelListResult.status === "rejected") {
			warnOnce(
				`Agent RPC model helpers unavailable: ${modelListResult.reason instanceof Error ? modelListResult.reason.message : String(modelListResult.reason)}`,
			);
		}
		if (commandListResult.status === "rejected") {
			warnOnce(
				`Agent RPC slash-command helpers unavailable: ${commandListResult.reason instanceof Error ? commandListResult.reason.message : String(commandListResult.reason)}`,
			);
		}
		const runtimeModels =
			modelListResult.status === "fulfilled" ? (modelListResult.value.models ?? []) : state.model ? [state.model] : [];
		const commands = commandListResult.status === "fulfilled" ? (commandListResult.value.commands ?? []) : [];
		const currentThinkingModel = resolveThinkingModel(runtimeModels, state.model);
		const slashCommands = commands
			.filter((command) => command.name && command.source !== "skill")
			.map((command) => ({
				name: command.name!,
				description: command.description,
				insertText: `/${command.name} `,
			}));
		const skills = commands
			.filter((command) => command.name?.startsWith("skill:") || command.source === "skill")
			.map((command) => {
				const name = command.name?.replace(/^skill:/, "") ?? "";
				return {
					name,
					description: command.description,
					insertText: `/skill:${name} `,
				};
			})
			.filter((skill) => skill.name);
		return {
			models: buildHelperModelOptions(runtimeModels, state.model, {
				enabledModels: this.settings.get("enabledModels"),
				...defaultModelConfig(this.settings),
			}),
			thinkingLevels: getSupportedThinkingLevels(currentThinkingModel),
			nativeCommands: NATIVE_PI_COMMANDS,
			slashCommands,
			skills,
			requiresAttach: false,
		};
	}

	async prompt(mode: PromptMode, text: string): Promise<CommandResult> {
		if (!text.trim()) {
			return { success: false, error: "Prompt text is required." };
		}
		if (this.currentState.isStreaming && mode === "normal") {
			return { success: false, error: "Session is busy. Use Steer or Follow-up." };
		}
		try {
			if (this.currentState.isStreaming && mode === "steer") {
				await this.request({ type: "steer", message: text });
			} else if (this.currentState.isStreaming && mode === "followUp") {
				await this.request({ type: "follow_up", message: text });
			} else {
				await this.request({ type: "prompt", message: text });
			}
			return { success: true };
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	}

	async runNativeCommand(command: NativePiCommandName, args: string): Promise<CommandResult> {
		const descriptor = nativePiCommandForName(command);
		if (descriptor.requiresIdle && this.currentState.isStreaming) {
			return { success: false, error: `/${command} requires the attached pi session to be idle. Stop or wait first.` };
		}

		const trimmedArgs = args.trim();
		const argumentError = (() => {
			switch (command) {
				case "new":
				case "clone":
				case "session":
				case "abort":
					return requireNoArgs(command, trimmedArgs);
				case "name":
					return requireArgs(command, trimmedArgs, "a session name");
				case "fork":
					return requireArgs(command, trimmedArgs, "an entry id");
				case "compact":
				case "export":
					return undefined;
			}
		})();
		if (argumentError) return { success: false, error: argumentError };

		try {
			let payload: unknown;
			switch (command) {
				case "new":
					payload = await this.request({ type: "new_session" });
					break;
				case "compact":
					payload = await this.request(
						{
							type: "compact",
							...(trimmedArgs ? { customInstructions: trimmedArgs } : {}),
						},
						LONG_COMMAND_TIMEOUT_MS,
					);
					break;
				case "name":
					payload = await this.request({ type: "set_session_name", name: trimmedArgs });
					this.onEvent({
						kind: "note",
						ts: Date.now(),
						noteType: "status",
						level: "info",
						text: `Session name set to “${trimmedArgs}”.`,
					});
					break;
				case "session": {
					const [state, stats] = await Promise.all([
						this.request<RpcState>({ type: "get_state" }),
						this.request<RpcStats>({ type: "get_session_stats" }).catch(() => undefined),
					]);
					this.currentState = { ...this.currentState, ...state };
					this.metrics = statsToMetrics(stats);
					const text = sessionInfoText(this.currentState, this.metrics);
					this.onEvent({
						kind: "note",
						ts: Date.now(),
						noteType: "status",
						level: "info",
						text,
					});
					payload = { state, stats };
					break;
				}
				case "fork":
					payload = await this.request({ type: "fork", entryId: trimmedArgs }, LONG_COMMAND_TIMEOUT_MS);
					break;
				case "clone":
					payload = await this.request({ type: "clone" }, LONG_COMMAND_TIMEOUT_MS);
					break;
				case "export":
					payload = await this.request(
						{
							type: "export_html",
							...(trimmedArgs ? { outputPath: trimmedArgs } : {}),
						},
						LONG_COMMAND_TIMEOUT_MS,
					);
					this.onEvent({
						kind: "note",
						ts: Date.now(),
						noteType: "status",
						level: "info",
						text:
							payload && typeof payload === "object" && "path" in payload
								? `Exported session HTML to ${String((payload as { path?: unknown }).path)}.`
								: "Exported session HTML.",
					});
					break;
				case "abort":
					payload = await this.request({ type: "abort" });
					break;
			}

			await this.refreshOverlay().catch(() => undefined);
			this.emitState();
			return { success: true, payload };
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	}

	async abort(): Promise<CommandResult> {
		try {
			await this.request({ type: "abort" });
			await this.refreshOverlay().catch(() => undefined);
			this.emitState();
			return { success: true };
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	}

	async setModel(provider: string, modelId: string): Promise<CommandResult> {
		if (this.currentState.isStreaming) {
			return { success: false, error: "Stop the current agent loop before switching models." };
		}
		try {
			const data = await this.request({ type: "set_model", provider, modelId });
			this.currentState = { ...this.currentState, model: data as RpcModel };
			await this.refreshOverlay().catch(() => undefined);
			this.emitState();
			return { success: true, payload: data };
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	}

	async setThinkingLevel(level: ThinkingLevel): Promise<CommandResult> {
		try {
			await this.request({ type: "set_thinking_level", level });
			await this.refreshOverlay().catch(() => undefined);
			this.emitState();
			return { success: true, payload: { level: this.currentState.thinkingLevel } };
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	}

	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.disposed = true;
		for (const [id, pending] of this.pending) {
			clearTimeout(pending.timer);
			pending.reject(new Error("RPC session detached."));
			this.pending.delete(id);
		}
		if (this.process.stdin.writable) {
			this.process.stdin.end();
		}
		if (!this.process.killed) {
			this.process.kill("SIGTERM");
		}
	}
}

export const createRpcSessionController = RpcSessionController.create;
