import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	NodeConfigSchema,
	applyNodeConfigOverrides,
	defaultDataDir,
	ensureDir,
	legacyNodeConfigPath,
	nodeConfigPath,
	readNodeConfigFile,
	writeNodeConfigFile,
} from "@pi-lan-hub/shared";
import { type RestartCommand, createSelfRestartLifecycle, maybeWaitForRestartParent } from "./restart-controller.ts";

export type NodeCliArgMap = Map<string, string | boolean>;

export function parseNodeCliArgs(argv: string[]): NodeCliArgMap {
	const args = new Map<string, string | boolean>();
	for (let index = 0; index < argv.length; index += 1) {
		const value = argv[index];
		if (!value?.startsWith("--")) continue;
		const key = value.slice(2);
		const next = argv[index + 1];
		if (!next || next.startsWith("--")) {
			args.set(key, true);
			continue;
		}
		args.set(key, next);
		index += 1;
	}
	return args;
}

function stringArg(args: NodeCliArgMap, key: string, legacyKey?: string): string | undefined {
	const direct = args.get(key);
	if (typeof direct === "string") return String(direct);
	if (!legacyKey) return undefined;
	const legacy = args.get(legacyKey);
	return typeof legacy === "string" ? String(legacy) : undefined;
}

function numberArg(args: NodeCliArgMap, key: string): number | undefined {
	const value = args.get(key);
	return typeof value === "string" ? Number(value) : undefined;
}

function resolveConfigPaths(args: NodeCliArgMap, cwd: string, dataDir: string) {
	const explicitConfigPath = stringArg(args, "config");
	if (explicitConfigPath) {
		const resolved = resolve(cwd, explicitConfigPath);
		return { configPath: resolved, readPath: resolved };
	}
	const preferredPath = nodeConfigPath();
	if (existsSync(preferredPath)) {
		return { configPath: preferredPath, readPath: preferredPath };
	}
	const legacyPath = legacyNodeConfigPath(dataDir);
	return {
		configPath: preferredPath,
		readPath: existsSync(legacyPath) ? legacyPath : undefined,
	};
}

export function resolveNodeConfigFromArgs(args: NodeCliArgMap, options: { cwd?: string; hostname?: string } = {}) {
	const cwd = options.cwd ?? process.cwd();
	const hostname = options.hostname ?? Bun.env.HOSTNAME;
	const dataDir = ensureDir(
		typeof args.get("data-dir") === "string" ? resolve(cwd, String(args.get("data-dir"))) : defaultDataDir(),
	);
	const webDistDir =
		typeof args.get("web-dist") === "string" ? resolve(cwd, String(args.get("web-dist"))) : join(cwd, "apps/web/dist");
	const { configPath, readPath } = resolveConfigPaths(args, cwd, dataDir);
	const fileConfig = readPath
		? readNodeConfigFile(readPath, {
				dataDir,
				webDistDir,
			})
		: NodeConfigSchema.parse({
				deviceId: crypto.randomUUID(),
				host: stringArg(args, "host") ?? "0.0.0.0",
				port: numberArg(args, "port") ?? 8347,
				label: stringArg(args, "label") ?? hostname,
				allowPrivateOnly: args.get("allow-public") !== true,
				dataDir,
				webDistDir,
				rpcLoadExtensions: args.get("no-rpc-extensions") !== true,
				pollIntervalMs: numberArg(args, "poll-interval-ms") ?? 2000,
				terminalHistoryLines: 2000,
			});
	const config = applyNodeConfigOverrides(fileConfig, {
		host: stringArg(args, "host"),
		port: numberArg(args, "port"),
		label: stringArg(args, "label"),
		allowPrivateOnly: args.get("allow-public") === true ? false : undefined,
		dataDir,
		webDistDir,
		agentDir: stringArg(args, "agent-dir", "pi-agent-dir"),
		agentCommand: stringArg(args, "agent-command", "pi-command"),
		rpcLoadExtensions: args.get("no-rpc-extensions") === true ? false : undefined,
		pollIntervalMs: numberArg(args, "poll-interval-ms"),
	});
	if (!existsSync(configPath) || readPath !== configPath) {
		writeNodeConfigFile(configPath, config);
	}
	return { config, configPath };
}

export async function startNodeServerFromArgv(
	argv: string[],
	options: { cwd?: string; hostname?: string; restartCommand?: RestartCommand } = {},
) {
	const args = parseNodeCliArgs(argv);
	await maybeWaitForRestartParent(args);
	const { config, configPath } = resolveNodeConfigFromArgs(args, options);
	const lifecycle = options.restartCommand ? createSelfRestartLifecycle(options.restartCommand) : undefined;
	const { createNodeServer } = await import("./server.ts");
	const server = await createNodeServer({ config, lifecycle });
	await server.start();
	writeNodeConfigFile(configPath, config);
	return { server, config, configPath };
}

export function nodeStartupLines(
	config: { host: string; port: number; allowPrivateOnly: boolean },
	configPath: string,
) {
	const localHost = config.host === "0.0.0.0" ? "localhost" : config.host;
	return [
		`pi-lan-hub node listening on http://${config.host}:${config.port}`,
		`Open locally: http://${localHost}:${config.port}`,
		`Config: ${configPath}`,
		config.allowPrivateOnly
			? "LAN guardrail: private IP clients only"
			: "Warning: public IP access is allowed. Use only on a trusted network.",
	];
}
