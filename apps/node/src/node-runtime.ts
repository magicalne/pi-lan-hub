import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	NodeConfigSchema,
	defaultDataDir,
	ensureDir,
	nodeConfigPath,
	readJsonFile,
	writeJsonFile,
} from "@pi-lan-hub/shared";
import { type RestartCommand, createSelfRestartLifecycle, maybeWaitForRestartParent } from "./restart-controller.ts";
import { createNodeServer } from "./server.ts";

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

export function resolveNodeConfigFromArgs(args: NodeCliArgMap, options: { cwd?: string; hostname?: string } = {}) {
	const cwd = options.cwd ?? process.cwd();
	const hostname = options.hostname ?? Bun.env.HOSTNAME;
	const dataDir = ensureDir(typeof args.get("data-dir") === "string" ? String(args.get("data-dir")) : defaultDataDir());
	const configPath = typeof args.get("config") === "string" ? String(args.get("config")) : nodeConfigPath(dataDir);

	if (!existsSync(configPath)) {
		const defaultConfig = NodeConfigSchema.parse({
			deviceId: crypto.randomUUID(),
			host: typeof args.get("host") === "string" ? String(args.get("host")) : "0.0.0.0",
			port: typeof args.get("port") === "string" ? Number(args.get("port")) : 8347,
			label: typeof args.get("label") === "string" ? String(args.get("label")) : hostname,
			allowPrivateOnly: args.get("allow-public") !== true,
			dataDir,
			webDistDir: join(cwd, "apps/web/dist"),
			piAgentDir: typeof args.get("pi-agent-dir") === "string" ? String(args.get("pi-agent-dir")) : undefined,
			piCommand: typeof args.get("pi-command") === "string" ? String(args.get("pi-command")) : "pi",
			rpcLoadExtensions: args.get("no-rpc-extensions") !== true,
			pollIntervalMs: typeof args.get("poll-interval-ms") === "string" ? Number(args.get("poll-interval-ms")) : 2000,
			terminalHistoryLines: 2000,
		});
		writeJsonFile(configPath, defaultConfig);
	}

	const fileConfig = readJsonFile(configPath, NodeConfigSchema);
	const config = NodeConfigSchema.parse({
		...fileConfig,
		host: typeof args.get("host") === "string" ? String(args.get("host")) : fileConfig.host,
		port: typeof args.get("port") === "string" ? Number(args.get("port")) : fileConfig.port,
		label: typeof args.get("label") === "string" ? String(args.get("label")) : fileConfig.label,
		allowPrivateOnly: args.get("allow-public") === true ? false : fileConfig.allowPrivateOnly,
		webDistDir:
			typeof args.get("web-dist") === "string"
				? String(args.get("web-dist"))
				: (fileConfig.webDistDir ?? join(cwd, "apps/web/dist")),
		piAgentDir: typeof args.get("pi-agent-dir") === "string" ? String(args.get("pi-agent-dir")) : fileConfig.piAgentDir,
		piCommand: typeof args.get("pi-command") === "string" ? String(args.get("pi-command")) : fileConfig.piCommand,
		rpcLoadExtensions: args.get("no-rpc-extensions") === true ? false : (fileConfig.rpcLoadExtensions ?? true),
		pollIntervalMs:
			typeof args.get("poll-interval-ms") === "string"
				? Number(args.get("poll-interval-ms"))
				: fileConfig.pollIntervalMs,
	});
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
	const server = await createNodeServer({ config, lifecycle });
	await server.start();
	writeJsonFile(configPath, config);
	return { server, config, configPath };
}

export function nodeStartupLines(
	config: { host: string; port: number; allowPrivateOnly: boolean },
	configPath: string,
) {
	const localHost = config.host === "0.0.0.0" ? "localhost" : config.host;
	return [
		`pi node listening on http://${config.host}:${config.port}`,
		`Open locally: http://${localHost}:${config.port}`,
		`Config: ${configPath}`,
		config.allowPrivateOnly
			? "LAN guardrail: private IP clients only"
			: "Warning: public IP access is allowed. Use only on a trusted network.",
	];
}
