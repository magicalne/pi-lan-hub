import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

type SettingsOptions = {
	cwd?: string;
	agentDir?: string;
};

type SettingsData = {
	enabledModels?: string[];
	modelRoles?: Record<string, string>;
};

let globalSettings: Settings | undefined;

async function loadSettingsData(agentDir: string): Promise<SettingsData> {
	for (const candidate of [join(agentDir, "config.yml"), join(agentDir, "settings.json")]) {
		try {
			const raw = await readFile(candidate, "utf8");
			const parsed = JSON.parse(raw) as SettingsData;
			return parsed && typeof parsed === "object" ? parsed : {};
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
				throw error;
			}
		}
	}
	return {};
}

export class Settings {
	private constructor(
		private readonly cwd: string,
		private readonly agentDir: string,
		private readonly data: SettingsData,
	) {}

	static async init(options: SettingsOptions = {}): Promise<Settings> {
		if (globalSettings) return globalSettings;
		const cwd = resolve(options.cwd ?? process.cwd());
		const agentDir = resolve(options.agentDir ?? process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".omp", "agent"));
		globalSettings = new Settings(cwd, agentDir, await loadSettingsData(agentDir));
		return globalSettings;
	}

	async cloneForCwd(cwd: string): Promise<Settings> {
		return new Settings(resolve(cwd), this.agentDir, this.data);
	}

	getAgentDir(): string {
		return this.agentDir;
	}

	get(path: string): unknown {
		if (path === "enabledModels") {
			return [...(this.data.enabledModels ?? [])];
		}
		return undefined;
	}

	getModelRole(role: string): string | undefined {
		return this.data.modelRoles?.[role];
	}
}
