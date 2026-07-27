import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { z } from "zod";

export const APP_NAME = "pi-lan-hub";
const SUPPORTED_RUNTIME_IDS = ["omp", "pi"] as const;

export const RuntimeIdSchema = z.enum(SUPPORTED_RUNTIME_IDS);
export type RuntimeId = z.infer<typeof RuntimeIdSchema>;

const RuntimeConfigInputSchema = z.object({
	label: z.string().optional(),
	command: z.string().optional(),
	home: z.string().optional(),
	default: z.boolean().optional(),
});

export const NodeRuntimeConfigSchema = z.object({
	id: RuntimeIdSchema,
	label: z.string().min(1),
	command: z.string().min(1),
	home: z.string().min(1),
});
export type NodeRuntimeConfig = z.infer<typeof NodeRuntimeConfigSchema>;
export type NodeRuntimeCatalog = Partial<Record<RuntimeId, NodeRuntimeConfig>>;

const RuntimeCatalogInputSchema = z
	.object({
		omp: RuntimeConfigInputSchema.optional(),
		pi: RuntimeConfigInputSchema.optional(),
	})
	.optional();

const NodeConfigInputSchema = z.object({
	deviceId: z.string().optional(),
	host: z.string().default("0.0.0.0"),
	port: z.number().int().positive().default(8347),
	label: z.string().optional(),
	allowPrivateOnly: z.boolean().default(true),
	dataDir: z.string(),
	webDistDir: z.string().optional(),
	workspaceDir: z.string().optional(),
	runtimes: RuntimeCatalogInputSchema,
	defaultRuntimeId: RuntimeIdSchema.optional(),
	agentDir: z.string().optional(),
	agentCommand: z.string().optional(),
	piAgentDir: z.string().optional(),
	piCommand: z.string().optional(),
	rpcLoadExtensions: z.boolean().default(true),
	pollIntervalMs: z.number().int().positive().default(2000),
	tmuxSocketName: z.string().optional(),
	terminalHistoryLines: z.number().int().positive().default(2000),
});

function defaultRuntimeLabel(runtimeId: RuntimeId): string {
	return runtimeId === "omp" ? "OMP" : "pi";
}

export function defaultRuntimeHome(runtimeId: RuntimeId): string {
	return join(homedir(), runtimeId === "omp" ? ".omp" : ".pi", "agent");
}

export function defaultRuntimeCommand(runtimeId: RuntimeId): string {
	return runtimeId;
}

function normalizeCommandName(command?: string): string | undefined {
	const candidate = basename(command ?? "")
		.trim()
		.toLowerCase();
	if (!candidate) return undefined;
	return candidate.endsWith(".exe") ? candidate.slice(0, -4) : candidate;
}

function inferRuntimeId(command?: string, home?: string, fallback: RuntimeId = "omp"): RuntimeId {
	const commandName = normalizeCommandName(command);
	if (commandName === "pi") return "pi";
	if (commandName === "omp") return "omp";
	if (home) {
		const resolvedHome = resolve(home);
		if (basename(resolvedHome) === "agent") {
			const profileDir = basename(dirname(resolvedHome));
			if (profileDir === ".pi") return "pi";
			if (profileDir === ".omp") return "omp";
		}
	}
	return fallback;
}

function peerBuiltInRuntimeHome(primaryHome: string, targetId: RuntimeId): string | undefined {
	const resolvedHome = resolve(primaryHome);
	if (basename(resolvedHome) !== "agent") return undefined;
	const profileDir = basename(dirname(resolvedHome));
	if (profileDir !== ".omp" && profileDir !== ".pi") return undefined;
	return join(dirname(dirname(resolvedHome)), `.${targetId}`, "agent");
}

function peerBuiltInRuntimeCommand(primaryCommand: string, targetId: RuntimeId): string {
	if (!isAbsolute(primaryCommand)) return targetId;
	return join(dirname(primaryCommand), targetId);
}

function normalizeRuntimeConfig(
	runtimeId: RuntimeId,
	input: z.input<typeof RuntimeConfigInputSchema> = {},
): NodeRuntimeConfig {
	return NodeRuntimeConfigSchema.parse({
		id: runtimeId,
		label: input.label ?? defaultRuntimeLabel(runtimeId),
		command: input.command ?? defaultRuntimeCommand(runtimeId),
		home: resolve(input.home ?? defaultRuntimeHome(runtimeId)),
	});
}

function defaultRuntimeCatalog(): { runtimes: NodeRuntimeCatalog; defaultRuntimeId: RuntimeId } {
	return {
		runtimes: {
			omp: normalizeRuntimeConfig("omp"),
			pi: normalizeRuntimeConfig("pi"),
		},
		defaultRuntimeId: "omp",
	};
}

function chooseDefaultRuntimeId(
	runtimes: NodeRuntimeCatalog,
	preferred?: RuntimeId,
	defaults: Partial<Record<RuntimeId, boolean>> = {},
): RuntimeId {
	if (preferred && runtimes[preferred]) return preferred;
	for (const runtimeId of SUPPORTED_RUNTIME_IDS) {
		if (defaults[runtimeId] && runtimes[runtimeId]) return runtimeId;
	}
	if (runtimes.omp) return "omp";
	if (runtimes.pi) return "pi";
	return "omp";
}

function hasConfiguredRuntimeCatalog(input: z.input<typeof NodeConfigInputSchema>): boolean {
	return Boolean(input.runtimes?.omp || input.runtimes?.pi);
}

function normalizeConfiguredRuntimeCatalog(input: z.input<typeof NodeConfigInputSchema>): {
	runtimes: NodeRuntimeCatalog;
	defaultRuntimeId: RuntimeId;
} {
	const runtimes: NodeRuntimeCatalog = {};
	const defaults: Partial<Record<RuntimeId, boolean>> = {};
	for (const runtimeId of SUPPORTED_RUNTIME_IDS) {
		const runtime = input.runtimes?.[runtimeId];
		if (!runtime) continue;
		runtimes[runtimeId] = normalizeRuntimeConfig(runtimeId, runtime);
		defaults[runtimeId] = runtime.default === true;
	}
	if (!runtimes.omp && !runtimes.pi) return defaultRuntimeCatalog();
	return {
		runtimes,
		defaultRuntimeId: chooseDefaultRuntimeId(runtimes, input.defaultRuntimeId, defaults),
	};
}

function normalizeLegacyRuntimeCatalog(input: z.input<typeof NodeConfigInputSchema>): {
	runtimes: NodeRuntimeCatalog;
	defaultRuntimeId: RuntimeId;
} {
	const primaryCommand = input.agentCommand ?? input.piCommand;
	const primaryHome = input.agentDir ?? input.piAgentDir;
	const primaryId = inferRuntimeId(primaryCommand, primaryHome, input.defaultRuntimeId ?? "omp");
	const primary = normalizeRuntimeConfig(primaryId, {
		command: primaryCommand,
		home: primaryHome,
	});
	const secondaryId: RuntimeId = primaryId === "omp" ? "pi" : "omp";
	const secondaryHome = peerBuiltInRuntimeHome(primary.home, secondaryId);
	const runtimes: NodeRuntimeCatalog = {
		[primary.id]: primary,
	};
	if (secondaryHome) {
		runtimes[secondaryId] = normalizeRuntimeConfig(secondaryId, {
			command: peerBuiltInRuntimeCommand(primary.command, secondaryId),
			home: secondaryHome,
		});
	}
	return {
		runtimes,
		defaultRuntimeId: primaryId,
	};
}

function runtimeCatalogInputFromConfig(config: NodeConfig): z.input<typeof RuntimeCatalogInputSchema> {
	const runtimes: z.input<typeof RuntimeCatalogInputSchema> = {};
	for (const runtimeId of SUPPORTED_RUNTIME_IDS) {
		const runtime = config.runtimes[runtimeId];
		if (!runtime) continue;
		runtimes[runtimeId] = {
			label: runtime.label,
			command: runtime.command,
			home: runtime.home,
			default: config.defaultRuntimeId === runtimeId,
		};
	}
	return runtimes;
}

export const NodeConfigSchema = NodeConfigInputSchema.transform((input) => {
	const runtimeCatalog = hasConfiguredRuntimeCatalog(input)
		? normalizeConfiguredRuntimeCatalog(input)
		: normalizeLegacyRuntimeCatalog(input);
	const defaultRuntime = runtimeCatalog.runtimes[runtimeCatalog.defaultRuntimeId] ?? normalizeRuntimeConfig("omp");
	return {
		deviceId: input.deviceId ?? crypto.randomUUID(),
		host: input.host,
		port: input.port,
		label: input.label,
		allowPrivateOnly: input.allowPrivateOnly,
		dataDir: resolve(input.dataDir),
		webDistDir: input.webDistDir ? resolve(input.webDistDir) : undefined,
		workspaceDir: resolve(input.workspaceDir ?? homedir()),
		runtimes: runtimeCatalog.runtimes,
		defaultRuntimeId: runtimeCatalog.defaultRuntimeId,
		agentDir: defaultRuntime.home,
		agentCommand: defaultRuntime.command,
		rpcLoadExtensions: input.rpcLoadExtensions,
		pollIntervalMs: input.pollIntervalMs,
		tmuxSocketName: input.tmuxSocketName,
		terminalHistoryLines: input.terminalHistoryLines,
	};
});
export type NodeConfig = z.infer<typeof NodeConfigSchema>;

const NodeTomlConfigSchema = z
	.object({
		node: z
			.object({
				id: z.string().optional(),
				label: z.string().optional(),
				host: z.string().optional(),
				port: z.number().int().positive().optional(),
				allow_private_only: z.boolean().optional(),
			})
			.optional(),
		workspace: z
			.object({
				root: z.string().optional(),
			})
			.optional(),
		runtimes: z
			.object({
				omp: RuntimeConfigInputSchema.optional(),
				pi: RuntimeConfigInputSchema.optional(),
			})
			.optional(),
		polling: z
			.object({
				session_interval_ms: z.number().int().positive().optional(),
			})
			.optional(),
		ui: z
			.object({
				terminal_history_lines: z.number().int().positive().optional(),
			})
			.optional(),
	})
	.passthrough();

type NodeConfigFileDefaults = {
	dataDir?: string;
	webDistDir?: string;
	rpcLoadExtensions?: boolean;
	tmuxSocketName?: string;
};

function stripTomlComment(line: string): string {
	let inDoubleQuote = false;
	let inSingleQuote = false;
	let escaped = false;
	for (let index = 0; index < line.length; index += 1) {
		const char = line[index];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (char === "\\" && inDoubleQuote) {
			escaped = true;
			continue;
		}
		if (char === '"' && !inSingleQuote) {
			inDoubleQuote = !inDoubleQuote;
			continue;
		}
		if (char === "'" && !inDoubleQuote) {
			inSingleQuote = !inSingleQuote;
			continue;
		}
		if (char === "#" && !inDoubleQuote && !inSingleQuote) {
			return line.slice(0, index);
		}
	}
	return line;
}

function parseTomlScalar(raw: string): unknown {
	if (raw.startsWith('"')) {
		return JSON.parse(raw);
	}
	if (raw.startsWith("'") && raw.endsWith("'")) {
		return raw.slice(1, -1);
	}
	if (raw === "true") return true;
	if (raw === "false") return false;
	if (/^[+-]?\d+$/.test(raw)) {
		return Number.parseInt(raw, 10);
	}
	throw new Error(`Unsupported TOML value: ${raw}`);
}

function parseTomlDocument(raw: string): unknown {
	const root: Record<string, unknown> = {};
	let sectionPath: string[] = [];
	for (const sourceLine of raw.split(/\r?\n/u)) {
		const line = stripTomlComment(sourceLine).trim();
		if (!line) continue;
		if (line.startsWith("[") && line.endsWith("]")) {
			sectionPath = line
				.slice(1, -1)
				.split(".")
				.map((part) => part.trim())
				.filter(Boolean);
			continue;
		}
		const separator = line.indexOf("=");
		if (separator < 0) {
			throw new Error(`Invalid TOML line: ${sourceLine}`);
		}
		const key = line.slice(0, separator).trim();
		const value = parseTomlScalar(line.slice(separator + 1).trim());
		let cursor: Record<string, unknown> = root;
		for (const part of sectionPath) {
			const next = cursor[part];
			if (typeof next !== "object" || next === null || Array.isArray(next)) {
				cursor[part] = {};
			}
			cursor = cursor[part] as Record<string, unknown>;
		}
		cursor[key] = value;
	}
	return root;
}

function parseTomlNodeConfig(raw: string, defaults: NodeConfigFileDefaults): NodeConfig {
	const parsed = NodeTomlConfigSchema.parse(parseTomlDocument(raw));
	return NodeConfigSchema.parse({
		deviceId: parsed.node?.id,
		host: parsed.node?.host,
		port: parsed.node?.port,
		label: parsed.node?.label,
		allowPrivateOnly: parsed.node?.allow_private_only,
		dataDir: defaults.dataDir ?? defaultDataDir(),
		webDistDir: defaults.webDistDir,
		workspaceDir: parsed.workspace?.root,
		runtimes: parsed.runtimes,
		rpcLoadExtensions: defaults.rpcLoadExtensions,
		pollIntervalMs: parsed.polling?.session_interval_ms,
		tmuxSocketName: defaults.tmuxSocketName,
		terminalHistoryLines: parsed.ui?.terminal_history_lines,
	});
}

export function defaultDataDir(): string {
	return join(homedir(), "Library", "Application Support", APP_NAME);
}

export function defaultConfigDir(): string {
	const configHome = process.env.XDG_CONFIG_HOME;
	return join(resolve(configHome ?? join(homedir(), ".config")), APP_NAME);
}

export function defaultWorkspaceDir(): string {
	return homedir();
}

export function ensureDir(path: string): string {
	mkdirSync(path, { recursive: true });
	return path;
}

export function nodeConfigPath(baseDir = defaultConfigDir()): string {
	return join(baseDir, "config.toml");
}

export function legacyNodeConfigPath(baseDir = defaultDataDir()): string {
	return join(baseDir, "node.json");
}

export function randomToken(prefix = "plh"): string {
	return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}${crypto.randomUUID().replace(/-/g, "")}`;
}

export function writeJsonFile(path: string, data: unknown): void {
	ensureDir(dirname(path));
	writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function readJsonFile<S extends z.ZodTypeAny>(path: string, schema: S): z.output<S> {
	const raw = readFileSync(path, "utf8");
	return schema.parse(JSON.parse(raw));
}

export function maybeReadJsonFile<S extends z.ZodTypeAny>(path: string, schema: S): z.output<S> | undefined {
	if (!existsSync(path)) return undefined;
	return readJsonFile(path, schema);
}

function quoteToml(value: string): string {
	return JSON.stringify(value);
}

export function nodeConfigToToml(config: NodeConfig): string {
	const lines: string[] = [
		"[node]",
		`id = ${quoteToml(config.deviceId)}`,
		`host = ${quoteToml(config.host)}`,
		`port = ${config.port}`,
		`allow_private_only = ${config.allowPrivateOnly}`,
	];
	if (config.label) {
		lines.splice(2, 0, `label = ${quoteToml(config.label)}`);
	}
	lines.push("", "[workspace]", `root = ${quoteToml(config.workspaceDir)}`);
	for (const runtimeId of SUPPORTED_RUNTIME_IDS) {
		const runtime = config.runtimes[runtimeId];
		if (!runtime) continue;
		lines.push(
			"",
			`[runtimes.${runtimeId}]`,
			`label = ${quoteToml(runtime.label)}`,
			`command = ${quoteToml(runtime.command)}`,
			`home = ${quoteToml(runtime.home)}`,
		);
		if (config.defaultRuntimeId === runtimeId) {
			lines.push("default = true");
		}
	}
	lines.push(
		"",
		"[polling]",
		`session_interval_ms = ${config.pollIntervalMs}`,
		"",
		"[ui]",
		`terminal_history_lines = ${config.terminalHistoryLines}`,
	);
	return lines.join("\n");
}

export function writeNodeConfigFile(path: string, config: NodeConfig): void {
	if (path.toLowerCase().endsWith(".json")) {
		writeJsonFile(path, config);
		return;
	}
	ensureDir(dirname(path));
	writeFileSync(path, `${nodeConfigToToml(config)}\n`, "utf8");
}

export function readNodeConfigFile(path: string, defaults: NodeConfigFileDefaults = {}): NodeConfig {
	const raw = readFileSync(path, "utf8");
	if (path.toLowerCase().endsWith(".json")) {
		return NodeConfigSchema.parse({
			...defaults,
			...JSON.parse(raw),
		});
	}
	return parseTomlNodeConfig(raw, defaults);
}

export function maybeReadNodeConfigFile(path: string, defaults: NodeConfigFileDefaults = {}): NodeConfig | undefined {
	if (!existsSync(path)) return undefined;
	return readNodeConfigFile(path, defaults);
}

export function applyNodeConfigOverrides(
	config: NodeConfig,
	overrides: {
		host?: string;
		port?: number;
		label?: string;
		allowPrivateOnly?: boolean;
		dataDir?: string;
		webDistDir?: string;
		workspaceDir?: string;
		agentDir?: string;
		agentCommand?: string;
		piAgentDir?: string;
		piCommand?: string;
		rpcLoadExtensions?: boolean;
		pollIntervalMs?: number;
		tmuxSocketName?: string;
		terminalHistoryLines?: number;
	},
): NodeConfig {
	const runtimes = runtimeCatalogInputFromConfig(config) ?? {};
	let defaultRuntimeId = config.defaultRuntimeId;
	if (overrides.agentDir || overrides.agentCommand) {
		const runtimeId = inferRuntimeId(
			overrides.agentCommand ?? config.agentCommand,
			overrides.agentDir ?? config.agentDir,
			config.defaultRuntimeId,
		);
		const current = config.runtimes[runtimeId] ?? normalizeRuntimeConfig(runtimeId);
		runtimes[runtimeId] = {
			label: current.label,
			command: overrides.agentCommand ?? current.command,
			home: overrides.agentDir ?? current.home,
		};
		defaultRuntimeId = runtimeId;
	}
	if (overrides.piAgentDir || overrides.piCommand) {
		const current = config.runtimes.pi ?? normalizeRuntimeConfig("pi");
		runtimes.pi = {
			label: current.label,
			command: overrides.piCommand ?? current.command,
			home: overrides.piAgentDir ?? current.home,
		};
	}
	for (const runtimeId of SUPPORTED_RUNTIME_IDS) {
		const runtime = runtimes[runtimeId];
		if (!runtime) continue;
		runtime.default = defaultRuntimeId === runtimeId;
	}
	return NodeConfigSchema.parse({
		...config,
		host: overrides.host ?? config.host,
		port: overrides.port ?? config.port,
		label: overrides.label ?? config.label,
		allowPrivateOnly: overrides.allowPrivateOnly ?? config.allowPrivateOnly,
		dataDir: overrides.dataDir ?? config.dataDir,
		webDistDir: overrides.webDistDir ?? config.webDistDir,
		workspaceDir: overrides.workspaceDir ?? config.workspaceDir,
		runtimes,
		defaultRuntimeId,
		rpcLoadExtensions: overrides.rpcLoadExtensions ?? config.rpcLoadExtensions,
		pollIntervalMs: overrides.pollIntervalMs ?? config.pollIntervalMs,
		tmuxSocketName: overrides.tmuxSocketName ?? config.tmuxSocketName,
		terminalHistoryLines: overrides.terminalHistoryLines ?? config.terminalHistoryLines,
	});
}
