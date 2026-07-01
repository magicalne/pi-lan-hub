import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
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
  --repo-root <path>         Dev checkout that contains node_modules and apps/
  --config <path>            Explicit node config file (default: ~/.config/pi-lan-hub/config.toml)
  --data-dir <path>          Config/data directory for this launcher instance
  --host <host>              Node host to bind (default: 0.0.0.0)
  --port <port>              Node port (default: 8347)
  --web-dist <path>          Built web assets dir for the node-served UI
  --agent-command <path>     Agent executable path (default: omp)
  --pi-command <path>        Legacy alias for --agent-command
  --node-command <path>      node executable path for runtime shebang resolution
  --agent-dir <path>         Override agent dir
  --pi-agent-dir <path>      Legacy alias for --agent-dir
  --label <text>             Node label override
  --poll-interval-ms <ms>    Session polling interval override
  --allow-public             Disable private-LAN guardrail
  --no-rpc-extensions        Start agent RPC without loading extensions
`);
}

function stringFlag(flags: Map<string, string | boolean>, key: string): string | undefined {
	const value = flags.get(key);
	return typeof value === "string" ? String(value) : undefined;
}

function stringFlagChoice(flags: Map<string, string | boolean>, key: string, legacyKey?: string): string | undefined {
	return stringFlag(flags, key) ?? (legacyKey ? stringFlag(flags, legacyKey) : undefined);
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

function resolveFlagPath(value: string | undefined, cwd: string): string | undefined {
	return value ? resolve(cwd, value) : undefined;
}

function prependPath(existing: string | undefined, commandPath?: string): string | undefined {
	if (!commandPath) return existing;
	const commandDir = dirname(commandPath);
	if (!existing || existing.length === 0) return commandDir;
	const parts = existing.split(":");
	if (parts.includes(commandDir)) return existing;
	return `${commandDir}:${existing}`;
}

function applyRuntimePath(nodeCommand?: string) {
	const nextPath = prependPath(process.env.PATH, nodeCommand);
	if (nextPath) {
		process.env.PATH = nextPath;
	}
}

function packageDirFromRoot(root: string): string {
	return join(root, "node_modules", "@oh-my-pi", "pi-coding-agent");
}

function releaseWebDir(root: string): string {
	return join(root, "web");
}

function devWebDir(root: string): string {
	return join(root, "apps", "web", "dist");
}

function hasPackagedReleaseLayout(root: string): boolean {
	return existsSync(packageDirFromRoot(root)) && existsSync(releaseWebDir(root));
}

function hasDevCheckoutLayout(root: string): boolean {
	return existsSync(packageDirFromRoot(root)) && existsSync(devWebDir(root));
}

function compiledLauncherRoot(execPath = process.execPath, importMetaUrl = import.meta.url): string | undefined {
	if (!isCompiledLauncher(importMetaUrl)) return undefined;
	let candidate = dirname(realpathSync(execPath));
	while (true) {
		if (hasPackagedReleaseLayout(candidate) || hasDevCheckoutLayout(candidate)) {
			return candidate;
		}
		const parent = dirname(candidate);
		if (parent === candidate) {
			return undefined;
		}
		candidate = parent;
	}
}

export function launcherRootFromFlags(
	flags: Map<string, string | boolean>,
	options: { cwd?: string; execPath?: string; importMetaUrl?: string } = {},
): string {
	const cwd = options.cwd ?? process.cwd();
	const explicit = resolveFlagPath(stringFlag(flags, "repo-root"), cwd);
	if (explicit) return explicit;
	const inferredRoot = compiledLauncherRoot(options.execPath, options.importMetaUrl);
	if (inferredRoot) return inferredRoot;
	return cwd;
}

function serviceDataDir(serviceName: string): string {
	return ensureDir(join(defaultDataDir(), "services", serviceName));
}

function dataDirFromFlags(flags: Map<string, string | boolean>, serviceName: string, cwd: string): string {
	return ensureDir(resolveFlagPath(stringFlag(flags, "data-dir"), cwd) ?? serviceDataDir(serviceName));
}

function hostFromFlags(flags: Map<string, string | boolean>): string {
	return stringFlag(flags, "host") ?? "0.0.0.0";
}

function webDistFromFlags(flags: Map<string, string | boolean>, root: string, cwd: string): string {
	const explicit = resolveFlagPath(stringFlag(flags, "web-dist"), cwd);
	if (explicit) return explicit;
	if (existsSync(releaseWebDir(root))) return releaseWebDir(root);
	return devWebDir(root);
}

function isCompiledLauncher(importMetaUrl: string): boolean {
	return importMetaUrl.includes("$bunfs") || importMetaUrl.includes("~BUN") || importMetaUrl.includes("%7EBUN");
}

function nativeCacheDir(): string {
	const xdgDataHome = process.env.XDG_DATA_HOME;
	if (xdgDataHome && existsSync(join(xdgDataHome, "omp"))) {
		return join(xdgDataHome, "omp", "natives");
	}
	return join(homedir(), ".omp", "natives");
}

function syncNativeAddon(sourcePath: string, targetPath: string) {
	if (existsSync(targetPath)) {
		const sourceStat = statSync(sourcePath);
		const targetStat = statSync(targetPath);
		if (sourceStat.size === targetStat.size) return;
	}
	copyFileSync(sourcePath, targetPath);
}

export function ensureCompiledLauncherNatives(
	root: string,
	packageDir = packageDirFromRoot(root),
	importMetaUrl = import.meta.url,
) {
	if (!isCompiledLauncher(importMetaUrl)) return;
	if (!existsSync(packageDir)) {
		throw new Error(
			`Compiled launcher could not find ${packageDir}. Package the release layout or pass --repo-root for a dev checkout.`,
		);
	}

	const realPackageDir = realpathSync(packageDir);
	const nativesPackageDir = join(dirname(realPackageDir), "pi-natives");
	const nativeDir = join(nativesPackageDir, "native");
	const packageJsonPath = join(nativesPackageDir, "package.json");
	if (!existsSync(nativeDir) || !existsSync(packageJsonPath)) {
		return;
	}

	const { version } = JSON.parse(readFileSync(packageJsonPath, "utf8")) as { version?: string };
	if (!version) {
		throw new Error(`Compiled launcher could not read the @oh-my-pi/pi-natives version from ${packageJsonPath}.`);
	}

	const addonPrefix = `pi_natives.${process.platform}-${process.arch}`;
	const addonFiles = readdirSync(nativeDir).filter((file) => file.startsWith(addonPrefix) && file.endsWith(".node"));
	if (addonFiles.length === 0) {
		return;
	}

	const targetDir = join(nativeCacheDir(), version);
	mkdirSync(targetDir, { recursive: true });
	for (const addonFile of addonFiles) {
		syncNativeAddon(join(nativeDir, addonFile), join(targetDir, addonFile));
	}
}

async function loadNodeRuntime(root: string) {
	const packageDir = packageDirFromRoot(root);
	if (!process.env.PI_PACKAGE_DIR && existsSync(packageDir)) {
		process.env.PI_PACKAGE_DIR = realpathSync(packageDir);
	}
	ensureCompiledLauncherNatives(root, packageDir);
	return import("./node-runtime.ts");
}

function nodeArgv(options: {
	dataDir: string;
	configPath?: string;
	host: string;
	port: number;
	webDist: string;
	agentCommand?: string;
	agentDir?: string;
	label?: string;
	pollIntervalMs?: number;
	allowPublic?: boolean;
	noRpcExtensions?: boolean;
}) {
	const argv = [
		"--data-dir",
		options.dataDir,
		"--host",
		options.host,
		"--port",
		String(options.port),
		"--web-dist",
		options.webDist,
	];
	if (options.configPath) {
		argv.push("--config", options.configPath);
	}
	if (options.agentCommand) {
		argv.push("--agent-command", options.agentCommand);
	}
	if (options.agentDir) {
		argv.push("--agent-dir", options.agentDir);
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
	const cwd = process.cwd();
	const root = launcherRootFromFlags(flags, { cwd, execPath: process.execPath, importMetaUrl: import.meta.url });
	const nodeCommand = resolveFlagPath(stringFlag(flags, "node-command"), cwd) ?? Bun.which("node") ?? undefined;
	applyRuntimePath(nodeCommand);
	const { nodeStartupLines, startNodeServerFromArgv } = await loadNodeRuntime(root);
	const { server, config, configPath } = await startNodeServerFromArgv(
		nodeArgv({
			dataDir: dataDirFromFlags(flags, "stable", cwd),
			configPath: resolveFlagPath(stringFlag(flags, "config"), cwd),
			host: hostFromFlags(flags),
			port: numberFlag(flags, "port", 8347),
			webDist: webDistFromFlags(flags, root, cwd),
			agentCommand: stringFlagChoice(flags, "agent-command", "pi-command"),
			agentDir: stringFlagChoice(flags, "agent-dir", "pi-agent-dir"),
			label: stringFlag(flags, "label"),
			pollIntervalMs: stringFlag(flags, "poll-interval-ms") ? numberFlag(flags, "poll-interval-ms", 2000) : undefined,
			allowPublic: flags.get("allow-public") === true,
			noRpcExtensions: flags.get("no-rpc-extensions") === true,
		}),
		{
			cwd: root,
			restartCommand: {
				command: process.argv[0] ?? process.execPath,
				args: process.argv.slice(1),
			},
		},
	);
	for (const line of nodeStartupLines(config, configPath)) {
		console.log(line);
	}
	console.log(`Launcher running from ${root}`);

	let shuttingDown = false;
	const shutdown = async (exitCode = 0) => {
		if (shuttingDown) {
			console.error("Force exiting.");
			process.exit(exitCode);
		}
		shuttingDown = true;
		console.log("Shutting down… (press Ctrl-C again to force)");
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

if (import.meta.main) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
