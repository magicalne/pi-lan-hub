import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { defaultDataDir, legacyNodeConfigPath, nodeConfigPath } from "@pi-lan-hub/shared";

async function commandExists(command: string) {
	const proc = Bun.spawn(["bash", "-lc", `command -v ${command}`], { stdout: "pipe", stderr: "pipe" });
	const code = await proc.exited;
	return code === 0;
}

const dataDir = defaultDataDir();
const configPath = nodeConfigPath();
const legacyConfigPath = legacyNodeConfigPath(dataDir);
const piAgentDir = join(homedir(), ".pi", "agent");
const checks = {
	bun: { ok: Boolean(process.versions.bun), detail: process.versions.bun ?? "not running under bun" },
	pi: { ok: await commandExists("pi"), detail: "pi command" },
	nodeConfig: {
		ok: existsSync(configPath) || existsSync(legacyConfigPath),
		detail: existsSync(configPath) ? configPath : legacyConfigPath,
	},
	piAgentDir: { ok: existsSync(piAgentDir), detail: piAgentDir },
	piSessionsDir: { ok: existsSync(join(piAgentDir, "sessions")), detail: join(piAgentDir, "sessions") },
	git: { ok: await commandExists("git"), detail: "git command" },
	legacyTmuxAvailable: { ok: await commandExists("tmux"), detail: "optional legacy dependency" },
};

console.log(JSON.stringify(checks, null, 2));
const failed = [checks.bun, checks.pi, checks.nodeConfig, checks.piAgentDir, checks.piSessionsDir, checks.git].some(
	(check) => !check.ok,
);
if (failed) process.exit(1);
