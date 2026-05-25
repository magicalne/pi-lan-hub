import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { SessionHarness } from "@pi-lan-hub/protocol";
import type { NodeConfig } from "@pi-lan-hub/shared";

type KnownHarnessId = "omp" | "pi";

export type SessionHarnessProfile = SessionHarness & {
	agentDir: string;
	agentCommand: string;
	sessionRoot: string;
};

function defaultAgentDir(harnessId: string): string {
	switch (harnessId) {
		case "omp":
			return join(homedir(), ".omp", "agent");
		case "pi":
			return join(homedir(), ".pi", "agent");
		default:
			return join(homedir(), `.${harnessId}`, "agent");
	}
}

function defaultHarnessCommand(harnessId: string): string {
	return harnessId;
}

function normalizedCommandName(command?: string): string | undefined {
	const candidate = basename(command ?? "")
		.trim()
		.toLowerCase();
	if (!candidate) return undefined;
	return candidate.endsWith(".exe") ? candidate.slice(0, -4) : candidate;
}

function inferHarnessId(agentCommand?: string, agentDir?: string): string {
	const commandName = normalizedCommandName(agentCommand);
	if (commandName === "omp" || commandName === "pi" || commandName === "codex") {
		return commandName;
	}
	if (commandName?.startsWith("claude")) {
		return "claude-code";
	}
	if (agentDir) {
		const resolvedDir = resolve(agentDir);
		if (basename(resolvedDir) === "agent") {
			const profileDir = basename(dirname(resolvedDir));
			if (profileDir === ".omp" || profileDir === ".pi") {
				return profileDir.slice(1);
			}
		}
	}
	return commandName ?? "omp";
}

function labelForHarnessId(harnessId: string): string {
	switch (harnessId) {
		case "omp":
			return "OMP";
		case "pi":
			return "pi";
		case "codex":
			return "Codex";
		case "claude-code":
			return "Claude Code";
		default:
			return harnessId
				.split(/[-_\s]+/)
				.filter(Boolean)
				.map((part) => part[0]?.toUpperCase() + part.slice(1))
				.join(" ");
	}
}

function toHarnessProfile(
	harnessId: string,
	agentDir: string | undefined,
	agentCommand: string | undefined,
): SessionHarnessProfile {
	const resolvedId = harnessId || inferHarnessId(agentCommand, agentDir);
	const resolvedDir = resolve(agentDir ?? defaultAgentDir(resolvedId));
	const resolvedCommand = agentCommand ?? defaultHarnessCommand(resolvedId);
	return {
		id: resolvedId,
		label: labelForHarnessId(resolvedId),
		agentDir: resolvedDir,
		agentCommand: resolvedCommand,
		sessionRoot: join(resolvedDir, "sessions"),
	};
}

function peerBuiltInAgentDir(primaryAgentDir: string, targetId: KnownHarnessId): string | undefined {
	const resolvedDir = resolve(primaryAgentDir);
	if (basename(resolvedDir) !== "agent") return undefined;
	const profileDir = basename(dirname(resolvedDir));
	if (profileDir !== ".omp" && profileDir !== ".pi") return undefined;
	return join(dirname(dirname(resolvedDir)), `.${targetId}`, "agent");
}

function peerBuiltInCommand(primaryCommand: string, targetId: KnownHarnessId): string {
	if (!isAbsolute(primaryCommand)) return targetId;
	return join(dirname(primaryCommand), targetId);
}

export function resolveNodeHarnesses(config: NodeConfig): SessionHarnessProfile[] {
	const primaryId = inferHarnessId(config.agentCommand, config.agentDir);
	const primary = toHarnessProfile(primaryId, config.agentDir, config.agentCommand);
	const profiles = new Map<string, SessionHarnessProfile>([[primary.sessionRoot, primary]]);
	const primaryCommand = config.agentCommand ?? defaultHarnessCommand(primaryId);
	for (const harnessId of ["omp", "pi"] as const) {
		if (harnessId === primary.id) continue;
		const peerDir = peerBuiltInAgentDir(primary.agentDir, harnessId);
		if (!peerDir) continue;
		const profile = toHarnessProfile(harnessId, peerDir, peerBuiltInCommand(primaryCommand, harnessId));
		profiles.set(profile.sessionRoot, profile);
	}
	return [...profiles.values()];
}
