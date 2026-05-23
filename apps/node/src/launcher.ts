import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { defaultDataDir, ensureDir } from "@pi-lan-hub/shared";
import { maybeWaitForRestartParent } from "./restart-controller.ts";

function parseArgs(argv: string[]): Map<string, string | boolean> {
	const flags = new Map<string, string | boolean>();
	for (let index = 0; index < argv.length; index += 1) {
		const value = argv[index];
		if (!value) continue;
		if (!value.startsWith("--")) {
			throw new Error(`Unexpected positional argument: ${value}. The launcher no longer uses prod/dev modes.`);
		}
		const key = value.slice(2);
		const next = argv[index + 1];
		if (!next || next.startsWith("--")) {
			flags.set(key, true);
			continue;
		}
		flags.set(key, next);
		index += 1;
	}
	return flags;
}

function usage() {
	console.log(`pi-lan-hub launcher

Usage:
  pi-lan-hub-launcher [options]

Options:
  --repo-root <path>         Repo checkout that contains node_modules and apps/
  --data-dir <path>          Config/data directory for this launcher instance
  --host <host>              Node host to bind (default: 0.0.0.0)
  --port <port>              Node port (default: 8347)
  --web-dist <path>          Built web assets dir for the node-served UI
  --pi-command <path>        pi executable path
  --node-command <path>      node executable path for pi shebang resolution
  --pi-agent-dir <path>      Override PI agent dir
  --label <text>             Node label override
  --poll-interval-ms <ms>    Session polling interval override
  --allow-public             Disable private-LAN guardrail
  --no-rpc-extensions        Start pi RPC without loading extensions
`);
}

function stringFlag(flags: Map<string, string | boolean>, key: string): string | undefined {
	const value = flags.get(key);
	return typeof value === "string" ? String(value) : undefined;
}

function numberFlag(flags: Map<string, string | boolean>, key: string, fallback: number): number {
	const raw = stringFlag(flags, key);
	if (!raw) return fallback;
	const value = Number(raw);
	if (!Number.isInteger(value) || value <= 0) {
		throw new Error(`Invalid --${key}: ${raw}`);
	}
	return value;
}

function prependPath(existing: string | undefined, commandPath?: string): string | undefined {
	if (!commandPath) return existing;
	const commandDir = dirname(commandPath);
	if (!existing || existing.length === 0) return commandDir;
	const parts = existing.split(":");
	if (parts.includes(commandDir)) return existing;
	return `${commandDir}:${existing}`;
}

function applyRuntimePath(nodeCommand?: string, bunCommand?: string) {
	const nextPath = prependPath(prependPath(process.env.PATH, nodeCommand), bunCommand);
	if (nextPath) {
		process.env.PATH = nextPath;
	}
}

function repoRootFromFlags(flags: Map<string, string | boolean>): string {
	return stringFlag(flags, "repo-root") ?? process.cwd();
}

function serviceDataDir(serviceName: string): string {
	return ensureDir(join(defaultDataDir(), "services", serviceName));
}

function dataDirFromFlags(flags: Map<string, string | boolean>, serviceName: string): string {
	return ensureDir(stringFlag(flags, "data-dir") ?? serviceDataDir(serviceName));
}

function hostFromFlags(flags: Map<string, string | boolean>): string {
	return stringFlag(flags, "host") ?? "0.0.0.0";
}

function webDistFromFlags(flags: Map<string, string | boolean>, repoRoot: string): string {
	return stringFlag(flags, "web-dist") ?? join(repoRoot, "apps/web/dist");
}

async function loadNodeRuntime(repoRoot: string) {
	const packageDir = join(repoRoot, "node_modules", "@earendil-works", "pi-coding-agent");
	if (!process.env.PI_PACKAGE_DIR && existsSync(packageDir)) {
		process.env.PI_PACKAGE_DIR = packageDir;
	}
	return import("./node-runtime.ts");
}

function nodeArgv(options: {
	serviceName: string;
	dataDir: string;
	host: string;
	port: number;
	webDist: string;
	piCommand?: string;
	piAgentDir?: string;
	label?: string;
	pollIntervalMs?: number;
	allowPublic?: boolean;
	noRpcExtensions?: boolean;
}) {
	const argv = [
		"--data-dir",
		options.dataDir,
		"--config",
		join(options.dataDir, "node.json"),
		"--host",
		options.host,
		"--port",
		String(options.port),
		"--web-dist",
		options.webDist,
	];
	if (options.piCommand) {
		argv.push("--pi-command", options.piCommand);
	}
	if (options.piAgentDir) {
		argv.push("--pi-agent-dir", options.piAgentDir);
	}
	if (options.label) {
		argv.push("--label", options.label);
	}
	if (typeof options.pollIntervalMs === "number") {
		argv.push("--poll-interval-ms", String(options.pollIntervalMs));
	}
	if (options.allowPublic) {
		argv.push("--allow-public");
	}
	if (options.noRpcExtensions) {
		argv.push("--no-rpc-extensions");
	}
	return argv;
}

async function runLauncher(flags: Map<string, string | boolean>) {
	await maybeWaitForRestartParent(flags);
	const repoRoot = repoRootFromFlags(flags);
	const nodeCommand = stringFlag(flags, "node-command") ?? Bun.which("node") ?? undefined;
	applyRuntimePath(nodeCommand);
	const { nodeStartupLines, startNodeServerFromArgv } = await loadNodeRuntime(repoRoot);
	const { server, config, configPath } = await startNodeServerFromArgv(
		nodeArgv({
			serviceName: "stable",
			dataDir: dataDirFromFlags(flags, "stable"),
			host: hostFromFlags(flags),
			port: numberFlag(flags, "port", 8347),
			webDist: webDistFromFlags(flags, repoRoot),
			piCommand: stringFlag(flags, "pi-command"),
			piAgentDir: stringFlag(flags, "pi-agent-dir"),
			label: stringFlag(flags, "label"),
			pollIntervalMs: stringFlag(flags, "poll-interval-ms") ? numberFlag(flags, "poll-interval-ms", 2000) : undefined,
			allowPublic: flags.get("allow-public") === true,
			noRpcExtensions: flags.get("no-rpc-extensions") === true,
		}),
		{
			cwd: repoRoot,
			restartCommand: {
				command: process.argv[0] ?? process.execPath,
				args: process.argv.slice(1),
			},
		},
	);
	for (const line of nodeStartupLines(config, configPath)) {
		console.log(line);
	}
	console.log(`Launcher running from ${repoRoot}`);

	let shuttingDown = false;
	const shutdown = async (exitCode = 0) => {
		if (shuttingDown) {
			// second Ctrl-C: force exit immediately.
			console.error("Force exiting.");
			process.exit(exitCode);
		}
		shuttingDown = true;
		console.log("Shutting down… (press Ctrl-C again to force)");
		// Hard timeout in case server.stop() hangs on something we don't own.
		const forceExit = setTimeout(() => {
			console.error("Shutdown timed out after 5s. Forcing exit.");
			process.exit(exitCode);
		}, 5000);
		forceExit.unref?.();
		try {
			await server.stop();
		} catch (error) {
			console.error("Error during shutdown:", error instanceof Error ? error.message : error);
		}
		process.exit(exitCode);
	};
	process.on("SIGINT", () => void shutdown(0));
	process.on("SIGTERM", () => void shutdown(0));
}

async function main() {
	const flags = parseArgs(Bun.argv.slice(2));
	if (flags.get("help") === true) {
		usage();
		return;
	}
	await runLauncher(flags);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
});
