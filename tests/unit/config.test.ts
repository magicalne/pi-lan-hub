import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeConfigSchema, nodeConfigPath, readJsonFile } from "@pi-lan-hub/shared";
import { parseNodeCliArgs, resolveNodeConfigFromArgs } from "../../apps/node/src/node-runtime.ts";

describe("node config parsing", () => {
	it("normalizes legacy config keys to neutral runtime fields", () => {
		const config = NodeConfigSchema.parse({
			deviceId: "node-1",
			dataDir: "/tmp/node-data",
			piAgentDir: "/tmp/pi-agent",
			piCommand: "pi",
			terminalHistoryLines: 2000,
		});
		expect(config.agentDir).toBe("/tmp/pi-agent");
		expect(config.agentCommand).toBe("pi");
		expect(Object.hasOwn(config, "piAgentDir")).toBe(false);
		expect(Object.hasOwn(config, "piCommand")).toBe(false);
	});

	it("prefers neutral config keys over legacy aliases", () => {
		const config = NodeConfigSchema.parse({
			deviceId: "node-1",
			dataDir: "/tmp/node-data",
			agentDir: "/tmp/omp-agent",
			agentCommand: "omp",
			piAgentDir: "/tmp/pi-agent",
			piCommand: "pi",
			terminalHistoryLines: 2000,
		});
		expect(config.agentDir).toBe("/tmp/omp-agent");
		expect(config.agentCommand).toBe("omp");
	});

	it("accepts neutral CLI flags and persists normalized config", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "pi-lan-node-config-"));
		try {
			const args = parseNodeCliArgs([
				"--data-dir",
				dataDir,
				"--agent-command",
				"/usr/local/bin/omp",
				"--agent-dir",
				"/tmp/omp-agent",
			]);
			const { config, configPath } = resolveNodeConfigFromArgs(args, { cwd: "/repo", hostname: "Demo Mac" });
			expect(config.agentCommand).toBe("/usr/local/bin/omp");
			expect(config.agentDir).toBe("/tmp/omp-agent");
			expect(configPath).toBe(nodeConfigPath(dataDir));
			const saved = readJsonFile(configPath, NodeConfigSchema);
			expect(saved.agentCommand).toBe("/usr/local/bin/omp");
			expect(saved.agentDir).toBe("/tmp/omp-agent");
			expect(Object.hasOwn(saved, "piCommand")).toBe(false);
			expect(Object.hasOwn(saved, "piAgentDir")).toBe(false);
		} finally {
			await rm(dataDir, { recursive: true, force: true });
		}
	});

	it("loads legacy config files and legacy CLI aliases through the neutral fields", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "pi-lan-node-config-legacy-"));
		try {
			const configPath = nodeConfigPath(dataDir);
			await writeFile(
				configPath,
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
			const args = parseNodeCliArgs([
				"--data-dir",
				dataDir,
				"--pi-command",
				"/custom/pi",
				"--pi-agent-dir",
				"/custom/pi-agent",
			]);
			const { config } = resolveNodeConfigFromArgs(args, { cwd: "/repo", hostname: "Demo Mac" });
			expect(config.agentCommand).toBe("/custom/pi");
			expect(config.agentDir).toBe("/custom/pi-agent");
		} finally {
			await rm(dataDir, { recursive: true, force: true });
		}
	});
});
