import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NodeConfigSchema, legacyNodeConfigPath, nodeConfigPath, readNodeConfigFile } from "@pi-lan-hub/shared";
import { parseNodeCliArgs, resolveNodeConfigFromArgs } from "../../apps/node/src/node-runtime.ts";

function restoreXdgConfigHome(previous: string | undefined): void {
	if (previous === undefined) {
		Reflect.deleteProperty(process.env, "XDG_CONFIG_HOME");
		return;
	}
	process.env.XDG_CONFIG_HOME = previous;
}

async function withXdgConfigHome<T>(configHome: string, fn: () => Promise<T>): Promise<T> {
	const previous = process.env.XDG_CONFIG_HOME;
	process.env.XDG_CONFIG_HOME = configHome;
	try {
		return await fn();
	} finally {
		restoreXdgConfigHome(previous);
	}
}

describe("node config parsing", () => {
	it("normalizes legacy config keys into the configured runtime catalog", () => {
		const config = NodeConfigSchema.parse({
			deviceId: "node-1",
			dataDir: "/tmp/node-data",
			piAgentDir: "/tmp/pi-agent",
			piCommand: "pi",
			terminalHistoryLines: 2000,
		});
		expect(config.defaultRuntimeId).toBe("pi");
		expect(config.agentDir).toBe("/tmp/pi-agent");
		expect(config.agentCommand).toBe("pi");
		expect(config.runtimes.pi?.home).toBe("/tmp/pi-agent");
		expect(config.runtimes.pi?.command).toBe("pi");
		expect(config.runtimes.omp).toBeUndefined();
		expect(Object.hasOwn(config, "piAgentDir")).toBe(false);
		expect(Object.hasOwn(config, "piCommand")).toBe(false);
	});

	it("prefers neutral legacy keys over legacy aliases", () => {
		const config = NodeConfigSchema.parse({
			deviceId: "node-1",
			dataDir: "/tmp/node-data",
			agentDir: "/tmp/omp-agent",
			agentCommand: "omp",
			piAgentDir: "/tmp/pi-agent",
			piCommand: "pi",
			terminalHistoryLines: 2000,
		});
		expect(config.defaultRuntimeId).toBe("omp");
		expect(config.agentDir).toBe("/tmp/omp-agent");
		expect(config.agentCommand).toBe("omp");
		expect(config.runtimes.omp?.home).toBe("/tmp/omp-agent");
	});

	it("parses runtime-catalog config and derives neutral runtime fields", () => {
		const config = NodeConfigSchema.parse({
			deviceId: "node-1",
			dataDir: "/tmp/node-data",
			runtimes: {
				omp: {
					command: "/opt/homebrew/bin/omp",
					home: "/tmp/omp-agent",
				},
				pi: {
					command: "/opt/homebrew/bin/pi",
					home: "/tmp/pi-agent",
					default: true,
				},
			},
			terminalHistoryLines: 2000,
		});
		expect(config.defaultRuntimeId).toBe("pi");
		expect(config.agentCommand).toBe("/opt/homebrew/bin/pi");
		expect(config.agentDir).toBe("/tmp/pi-agent");
		expect(config.runtimes.omp?.home).toBe("/tmp/omp-agent");
		expect(config.runtimes.pi?.label).toBe("pi");
	});

	it("normalizes workspaceDir to an absolute path", () => {
		const config = NodeConfigSchema.parse({
			deviceId: "node-1",
			dataDir: "/tmp/node-data",
			workspaceDir: "./workspace-root",
			terminalHistoryLines: 2000,
		});
		expect(config.workspaceDir).toBe(resolve("./workspace-root"));
	});

	it("prefers the XDG TOML config path and persists TOML config", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "pi-lan-node-config-data-"));
		const configHome = await mkdtemp(join(tmpdir(), "pi-lan-node-config-home-"));
		try {
			await withXdgConfigHome(configHome, async () => {
				const args = parseNodeCliArgs([
					"--data-dir",
					dataDir,
					"--agent-command",
					"/usr/local/bin/omp",
					"--agent-dir",
					"/tmp/omp-agent",
				]);
				const { config, configPath } = resolveNodeConfigFromArgs(args, { cwd: "/repo", hostname: "Demo Mac" });
				expect(configPath).toBe(join(configHome, "pi-lan-hub", "config.toml"));
				expect(config.agentCommand).toBe("/usr/local/bin/omp");
				expect(config.runtimes.omp?.home).toBe("/tmp/omp-agent");
				const savedRaw = await readFile(configPath, "utf8");
				expect(savedRaw).toContain("[runtimes.omp]");
				expect(savedRaw).toContain('command = "/usr/local/bin/omp"');
				const saved = readNodeConfigFile(configPath, {
					dataDir,
					webDistDir: "/repo/apps/web/dist",
				});
				expect(saved.defaultRuntimeId).toBe("omp");
				expect(saved.agentCommand).toBe("/usr/local/bin/omp");
				expect(saved.agentDir).toBe("/tmp/omp-agent");
			});
		} finally {
			await rm(configHome, { recursive: true, force: true });
			await rm(dataDir, { recursive: true, force: true });
		}
	});

	it("falls back to ~/.config when XDG_CONFIG_HOME is unset", () => {
		const previous = process.env.XDG_CONFIG_HOME;
		Reflect.deleteProperty(process.env, "XDG_CONFIG_HOME");
		try {
			expect(nodeConfigPath()).toBe(join(homedir(), ".config", "pi-lan-hub", "config.toml"));
		} finally {
			restoreXdgConfigHome(previous);
		}
	});

	it("loads legacy JSON fallback and migrates to preferred TOML while keeping JSON untouched", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "pi-lan-node-config-legacy-data-"));
		const configHome = await mkdtemp(join(tmpdir(), "pi-lan-node-config-legacy-home-"));
		const legacyPath = legacyNodeConfigPath(dataDir);
		try {
			await writeFile(
				legacyPath,
				`${JSON.stringify(
					{
						deviceId: "node-legacy",
						host: "127.0.0.1",
						port: 8347,
						label: "Legacy Node",
						allowPrivateOnly: true,
						dataDir,
						webDistDir: "/repo/apps/web/dist",
						piAgentDir: "/tmp/legacy-agent",
						piCommand: "pi",
						rpcLoadExtensions: false,
						pollIntervalMs: 2000,
						terminalHistoryLines: 2000,
					},
					null,
					2,
				)}\n`,
				"utf8",
			);
			await withXdgConfigHome(configHome, async () => {
				const args = parseNodeCliArgs([
					"--data-dir",
					dataDir,
					"--pi-command",
					"/custom/pi",
					"--pi-agent-dir",
					"/custom/pi-agent",
				]);
				const { config, configPath } = resolveNodeConfigFromArgs(args, { cwd: "/repo", hostname: "Demo Mac" });
				expect(configPath).toBe(join(configHome, "pi-lan-hub", "config.toml"));
				expect(config.defaultRuntimeId).toBe("pi");
				expect(config.agentCommand).toBe("/custom/pi");
				expect(config.agentDir).toBe("/custom/pi-agent");
				expect(await readFile(legacyPath, "utf8")).toContain('"piCommand": "pi"');
				const migrated = readNodeConfigFile(configPath, {
					dataDir,
					webDistDir: "/repo/apps/web/dist",
				});
				expect(migrated.runtimes.pi?.command).toBe("/custom/pi");
				expect(migrated.runtimes.pi?.home).toBe("/custom/pi-agent");
			});
		} finally {
			await rm(configHome, { recursive: true, force: true });
			await rm(dataDir, { recursive: true, force: true });
		}
	});
});
