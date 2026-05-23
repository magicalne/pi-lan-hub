import type { ThinkingLevel } from "@pi-lan-hub/protocol";

export type ThinkingLevelSupportModel = {
	reasoning?: boolean;
	thinkingLevelMap?: Partial<Record<ThinkingLevel, string | null>> | null;
};

export const THINKING_LEVELS: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high"];
export const EXTENDED_THINKING_LEVELS: ThinkingLevel[] = [...THINKING_LEVELS, "xhigh"];

export const THINKING_LEVEL_LABELS: Record<ThinkingLevel, string> = {
	off: "No reasoning",
	minimal: "Minimal",
	low: "Low",
	medium: "Medium",
	high: "High",
	xhigh: "X-High",
};

export const THINKING_LEVEL_DESCRIPTIONS: Record<ThinkingLevel, string> = {
	off: "No reasoning",
	minimal: "Very brief reasoning (~1k tokens)",
	low: "Light reasoning (~2k tokens)",
	medium: "Moderate reasoning (~8k tokens)",
	high: "Deep reasoning (~16k tokens)",
	xhigh: "Maximum reasoning (~32k tokens)",
};

export function getSupportedThinkingLevels(model?: ThinkingLevelSupportModel | null): ThinkingLevel[] {
	if (!model) return THINKING_LEVELS;
	if (!model.reasoning) return ["off"];
	return EXTENDED_THINKING_LEVELS.filter((level) => {
		const mappedLevel = model.thinkingLevelMap?.[level];
		if (mappedLevel === null) return false;
		if (level === "xhigh") return mappedLevel !== undefined;
		return true;
	});
}

export function formatThinkingLevelLabel(level?: string | null): string {
	if (!level) return "Thinking";
	if (level in THINKING_LEVEL_LABELS) {
		return THINKING_LEVEL_LABELS[level as ThinkingLevel];
	}
	return level;
}
