import { formatThinkingLevelLabel, getSupportedThinkingLevels } from "@pi-lan-hub/shared";
import { describe, expect, it } from "vitest";

describe("thinking helpers", () => {
	it("matches pi thinking-level availability rules, including xhigh gating", () => {
		expect(getSupportedThinkingLevels({ reasoning: true })).toEqual(["off", "minimal", "low", "medium", "high"]);
		expect(
			getSupportedThinkingLevels({
				reasoning: true,
				thinkingLevelMap: {
					minimal: null,
					xhigh: "max",
				},
			}),
		).toEqual(["off", "low", "medium", "high", "xhigh"]);
	});

	it("collapses non-reasoning models to off and formats human labels", () => {
		expect(getSupportedThinkingLevels({ reasoning: false })).toEqual(["off"]);
		expect(formatThinkingLevelLabel("off")).toBe("No reasoning");
		expect(formatThinkingLevelLabel("xhigh")).toBe("X-High");
	});
});
