import { spawn } from "node:child_process";
import { stripAnsi } from "@pi-lan-hub/shared";

export type TmuxPane = {
	paneId: string;
	sessionName: string;
	windowIndex: number;
	paneIndex: number;
	panePid?: number;
	paneCurrentPath?: string;
	paneCurrentCommand?: string;
	preview?: string;
};

export type TmuxSnapshot = {
	paneId: string;
	snapshotText: string;
	snapshotAnsi: string;
	lastCaptureAt?: number;
	streamingEnabled: boolean;
	mirrorMode: "pipe" | "poll" | "snapshot" | "off";
	unavailableReason?: string;
};

function tmuxBaseArgs(config: { tmuxSocketName?: string }): string[] {
	return config.tmuxSocketName ? ["-L", config.tmuxSocketName] : [];
}

async function runTmux(config: { tmuxSocketName?: string }, args: string[], stdin?: string) {
	return new Promise<string>((resolve, reject) => {
		const proc = spawn("tmux", [...tmuxBaseArgs(config), ...args]);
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
			if (code !== 0) {
				reject(new Error(stderr.trim() || `tmux exited with code ${code}`));
				return;
			}
			resolve(stdout);
		});
		if (stdin) proc.stdin.end(stdin);
	});
}

export async function listTmuxPanes(config: { tmuxSocketName?: string; terminalHistoryLines?: number }): Promise<
	TmuxPane[]
> {
	try {
		const format =
			"#{pane_id}\t#{session_name}\t#{window_index}\t#{pane_index}\t#{pane_pid}\t#{pane_current_path}\t#{pane_current_command}";
		const output = await runTmux(config, ["list-panes", "-a", "-F", format]);
		const rows: TmuxPane[] = [];
		for (const line of output
			.split("\n")
			.map((value) => value.trim())
			.filter(Boolean)) {
			const [paneId, sessionName, windowIndex, paneIndex, panePid, paneCurrentPath, paneCurrentCommand] =
				line.split("\t");
			if (!paneId || !sessionName) continue;
			rows.push({
				paneId,
				sessionName,
				windowIndex: Number(windowIndex ?? 0),
				paneIndex: Number(paneIndex ?? 0),
				panePid: panePid ? Number(panePid) : undefined,
				paneCurrentPath,
				paneCurrentCommand,
			});
		}
		return Promise.all(
			rows.map(async (pane) => {
				try {
					const preview = await capturePane(config, pane.paneId, 40);
					return {
						...pane,
						preview: preview.snapshotText.split("\n").slice(-8).join("\n").trim(),
					};
				} catch {
					return pane;
				}
			}),
		);
	} catch {
		return [];
	}
}

export async function capturePane(
	config: { tmuxSocketName?: string },
	paneId: string,
	historyLines = 2000,
): Promise<TmuxSnapshot> {
	let ansi: string;
	try {
		ansi = await runTmux(config, ["capture-pane", "-a", "-e", "-p", "-t", paneId, "-S", `-${historyLines}`]);
	} catch {
		ansi = await runTmux(config, ["capture-pane", "-e", "-p", "-t", paneId, "-S", `-${historyLines}`]);
	}
	return {
		paneId,
		snapshotAnsi: ansi,
		snapshotText: stripAnsi(ansi),
		lastCaptureAt: Date.now(),
		streamingEnabled: true,
		mirrorMode: "poll",
	};
}

export async function fallbackPastePrompt(
	config: { tmuxSocketName?: string },
	paneId: string,
	prompt: string,
): Promise<void> {
	await runTmux(config, ["set-buffer", "--", prompt]);
	await runTmux(config, ["paste-buffer", "-t", paneId]);
	await runTmux(config, ["send-keys", "-t", paneId, "Enter"]);
}

export async function paneMetadata(config: { tmuxSocketName?: string }, paneId: string): Promise<Partial<TmuxPane>> {
	const output = await runTmux(config, [
		"display-message",
		"-p",
		"-t",
		paneId,
		"#{pane_id}\t#{session_name}\t#{pane_current_path}\t#{pane_pid}",
	]);
	const [id, sessionName, paneCurrentPath, panePid] = output.trim().split("\t");
	return {
		paneId: id,
		sessionName,
		paneCurrentPath,
		panePid: panePid ? Number(panePid) : undefined,
	};
}
