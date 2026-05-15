import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { capturePane, fallbackPastePrompt, listTmuxPanes } from "../../apps/node/src/tmux.ts";
import { makeTempDir, removeTempDir, waitFor } from "../helpers.ts";

async function run(command: string) {
	return new Promise<string>((resolve, reject) => {
		const proc = spawn("bash", ["-lc", command]);
		let stdout = "";
		let stderr = "";
		proc.stdout.on("data", (chunk) => {
			stdout += chunk.toString();
		});
		proc.stderr.on("data", (chunk) => {
			stderr += chunk.toString();
		});
		proc.on("error", reject);
		proc.on("close", (code) => {
			if (code !== 0) reject(new Error(stderr || stdout || `Command failed: ${command}`));
			else resolve(stdout);
		});
	});
}

const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
	while (cleanup.length) {
		const dispose = cleanup.pop();
		if (dispose) await dispose();
	}
});

describe("tmux smoke tests", () => {
	it("discovers panes, captures snapshots, and pastes prompts via an isolated socket", async () => {
		const tempDir = await makeTempDir("pi-lan-hub-tmux-");
		cleanup.push(() => removeTempDir(tempDir));
		const socketName = `pi-lan-hub-test-${Date.now()}`;
		const outputFile = `${tempDir}/pane-output.txt`;
		const scriptPath = `${tempDir}/pane-loop.sh`;
		await writeFile(
			scriptPath,
			`#!/usr/bin/env bash\nprintf "ready\\n"\nwhile IFS= read line; do\n  printf "%s\\n" "$line" >> "${outputFile}"\ndone\n`,
			"utf8",
		);
		await run(`chmod +x ${scriptPath}`);
		await run(`tmux -L ${socketName} -f /dev/null new-session -d -s smoke ${scriptPath}`);
		cleanup.push(async () => {
			await run(`tmux -L ${socketName} kill-server || true`);
		});

		const panes = await listTmuxPanes({ tmuxSocketName: socketName, terminalHistoryLines: 100 });
		expect(panes.length).toBeGreaterThanOrEqual(1);
		const pane = panes[0]!;
		expect(pane.sessionName).toBe("smoke");

		await waitFor(
			async () => {
				const snapshot = await capturePane({ tmuxSocketName: socketName }, pane.paneId, 100);
				return snapshot.snapshotText.includes("ready");
			},
			5_000,
			100,
		);
		const snapshot = await capturePane({ tmuxSocketName: socketName }, pane.paneId, 100);
		expect(snapshot.snapshotText).toContain("ready");

		await fallbackPastePrompt({ tmuxSocketName: socketName }, pane.paneId, "hello from phone");
		await waitFor(
			async () => {
				const text = await readFile(outputFile, "utf8");
				return text.includes("hello from phone");
			},
			10_000,
			100,
		);
		const pasted = await readFile(outputFile, "utf8");
		expect(pasted).toContain("hello from phone");
	});
});
