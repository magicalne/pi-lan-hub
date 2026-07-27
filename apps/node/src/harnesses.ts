import { join } from "node:path";
import type { SessionHarness } from "@pi-lan-hub/protocol";
import type { NodeConfig, RuntimeId } from "@pi-lan-hub/shared";

const SUPPORTED_RUNTIME_IDS: RuntimeId[] = ["omp", "pi"];

export type SessionHarnessProfile = SessionHarness & {
	agentDir: string;
	agentCommand: string;
	sessionRoot: string;
};

function toHarnessProfile(config: NodeConfig, runtimeId: RuntimeId): SessionHarnessProfile | undefined {
	const runtime = config.runtimes[runtimeId];
	if (!runtime) return undefined;
	return {
		id: runtime.id,
		label: runtime.label,
		agentDir: runtime.home,
		agentCommand: runtime.command,
		sessionRoot: join(runtime.home, "sessions"),
	};
}

export function resolveNodeHarnesses(config: NodeConfig): SessionHarnessProfile[] {
	const orderedRuntimeIds = [
		config.defaultRuntimeId,
		...SUPPORTED_RUNTIME_IDS.filter((runtimeId) => runtimeId !== config.defaultRuntimeId),
	];
	return orderedRuntimeIds
		.map((runtimeId) => toHarnessProfile(config, runtimeId))
		.filter((profile): profile is SessionHarnessProfile => Boolean(profile));
}
