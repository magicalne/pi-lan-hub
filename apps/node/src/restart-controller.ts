import { type ChildProcess, spawn } from "node:child_process";

export type NodeServerLifecycle = {
	canRestart: boolean;
	requestRestart: () => Promise<void>;
};

export type RestartCommand = {
	command: string;
	args: string[];
};

const RESTART_WAIT_FOR_FLAG = "restart-wait-for";
const RESTART_POLL_MS = 150;
const RESTART_EXTRA_DELAY_MS = 250;
const RESTART_WAIT_TIMEOUT_MS = 30_000;
const RESTART_KILL_DELAY_MS = 200;

function hasProcessExited(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return false;
	} catch {
		return true;
	}
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePositiveInt(value: string | boolean | undefined): number | undefined {
	if (typeof value !== "string") return undefined;
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed <= 0) return undefined;
	return parsed;
}

function sanitizedArgv(argv: string[]): string[] {
	const next: string[] = [];
	for (let index = 0; index < argv.length; index += 1) {
		const value = argv[index];
		if (!value) continue;
		if (value === `--${RESTART_WAIT_FOR_FLAG}`) {
			index += 1;
			continue;
		}
		next.push(value);
	}
	return next;
}

export async function maybeWaitForRestartParent(args: Map<string, string | boolean>): Promise<void> {
	const waitForPid = parsePositiveInt(args.get(RESTART_WAIT_FOR_FLAG));
	if (!waitForPid || waitForPid === process.pid) return;
	const startedAt = Date.now();
	while (!hasProcessExited(waitForPid)) {
		if (Date.now() - startedAt > RESTART_WAIT_TIMEOUT_MS) {
			throw new Error(`Timed out waiting for prior pi-lan-hub process ${waitForPid} to exit before restart.`);
		}
		await sleep(RESTART_POLL_MS);
	}
	await sleep(RESTART_EXTRA_DELAY_MS);
}

/**
 * Build a restart lifecycle from an explicit restart command.
 *
 * `restartCommand.command` is the binary to spawn (Bun runtime or compiled binary).
 * `restartCommand.args` are the arguments to pass (already includes "run" + script for dev mode).
 *
 * The lifecycle will sanitize the args (strip any existing --restart-wait-for),
 * append the new --restart-wait-for flag with the current PID, spawn the child,
 * then kill the current process after a short delay.
 */
export function createSelfRestartLifecycle(restartCommand: RestartCommand): NodeServerLifecycle {
	const { command, args } = restartCommand;

	return {
		canRestart: true,
		async requestRestart() {
			if (!command) {
				throw new Error("Remote restart is unavailable: no restart command configured.");
			}

			const childArgs = [...sanitizedArgv(args), `--${RESTART_WAIT_FOR_FLAG}`, String(process.pid)];

			const child: ChildProcess = spawn(command, childArgs, {
				cwd: process.cwd(),
				env: process.env,
				detached: true,
				stdio: ["ignore", "ignore", "pipe"],
			});

			// Capture stderr so silent child failures are visible in the old process's logs.
			if (child.stderr) {
				let stderr = "";
				child.stderr.on("data", (chunk: Buffer) => {
					stderr += chunk.toString();
				});
				child.on("close", () => {
					if (stderr.trim()) {
						console.error(`[restart] child process stderr:\n${stderr.trimEnd()}`);
					}
				});
			}

			child.unref();

			// Give the child a moment to initialize before killing this process.
			// The child will wait for us to exit before binding the port,
			// so a longer delay here is safe.
			setTimeout(() => {
				try {
					process.kill(process.pid, "SIGTERM");
				} catch {
					process.exit(0);
				}
			}, RESTART_KILL_DELAY_MS);
		},
	};
}
