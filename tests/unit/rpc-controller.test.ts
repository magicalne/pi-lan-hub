import { describe, expect, it } from "vitest";
import { parseNativePiCommand } from "../../apps/node/src/native-commands.ts";
import { helperModelOptions, statsToMetrics } from "../../apps/node/src/rpc-controller.ts";

describe("rpc controller helpers", () => {
	it("parses supported and unsupported native pi slash commands", () => {
		expect(parseNativePiCommand("/compact focus on current changes")).toEqual({
			kind: "supported",
			command: "compact",
			args: "focus on current changes",
			raw: "/compact focus on current changes",
		});
		expect(parseNativePiCommand("  /new  ")).toEqual({
			kind: "supported",
			command: "new",
			args: "",
			raw: "/new  ",
		});
		expect(parseNativePiCommand("/resume")).toMatchObject({ kind: "unsupported", command: "resume" });
		expect(parseNativePiCommand("/review current diff")).toBeNull();
		expect(parseNativePiCommand("/skill:browser-tools")).toBeNull();
	});

	it("marks the current RPC model selected in helper options", () => {
		const options = helperModelOptions(
			[
				{
					provider: "github-copilot",
					id: "claude-sonnet-4-5",
					name: "Claude Sonnet 4.5",
					contextWindow: 200000,
					reasoning: true,
				},
				{
					provider: "github-copilot",
					id: "gpt-5.4",
					name: "GPT-5.4",
					contextWindow: 400000,
					reasoning: true,
				},
			],
			{ provider: "github-copilot", id: "gpt-5.4" },
		);

		expect(options.map((option) => `${option.provider}/${option.modelId}`)).toEqual([
			"github-copilot/claude-sonnet-4-5",
			"github-copilot/gpt-5.4",
		]);
		expect(options[0]?.selected).toBe(false);
		expect(options[1]).toMatchObject({ label: "GPT-5.4", selected: true, selectable: true, reasoning: true });
	});

	it("respects enabledModels scope and surfaces unavailable exact settings refs", () => {
		const options = helperModelOptions(
			[
				{
					provider: "openai",
					id: "gpt-5.4",
					name: "GPT-5.4",
					contextWindow: 400000,
					reasoning: true,
				},
				{
					provider: "anthropic",
					id: "claude-sonnet-4-5",
					name: "Claude Sonnet 4.5",
					contextWindow: 200000,
					reasoning: true,
				},
			],
			{ provider: "openai", id: "gpt-5.4" },
			{ enabledModels: ["openai/gpt-5.4", "deepseek/deepseek-v4-pro"] },
		);

		expect(options).toEqual([
			expect.objectContaining({
				provider: "openai",
				modelId: "gpt-5.4",
				selected: true,
				selectable: true,
				settingsRef: "openai/gpt-5.4",
			}),
			expect.objectContaining({
				provider: "deepseek",
				modelId: "deepseek-v4-pro",
				selected: false,
				selectable: false,
				settingsRef: "deepseek/deepseek-v4-pro",
				unavailableReason: "Listed in settings.json but not found in the current runtime model registry.",
			}),
		]);
	});

	it("keeps settings-driven placeholders instead of falling back to runtime models when no pattern matches", () => {
		const options = helperModelOptions(
			[
				{
					provider: "openai",
					id: "gpt-5.4",
					name: "GPT-5.4",
					contextWindow: 400000,
					reasoning: true,
				},
			],
			{ provider: "openai", id: "gpt-5.4" },
			{ enabledModels: ["glm-5.1", "github-copilot/gpt-5.5"] },
		);

		expect(options).toEqual([
			expect.objectContaining({
				provider: "settings",
				modelId: "glm-5.1",
				selectable: false,
				settingsRef: "glm-5.1",
				unavailableReason: "Pattern from settings.json did not match any models in the current runtime model registry.",
			}),
			expect.objectContaining({
				provider: "github-copilot",
				modelId: "gpt-5.5",
				selectable: false,
				settingsRef: "github-copilot/gpt-5.5",
				unavailableReason: "Listed in settings.json but not found in the current runtime model registry.",
			}),
		]);
	});

	it("maps pi RPC session stats into status bar metrics", () => {
		const metrics = statsToMetrics({
			userMessages: 2,
			assistantMessages: 3,
			toolResults: 4,
			totalMessages: 9,
			tokens: {
				input: 100,
				output: 50,
				cacheRead: 20,
				cacheWrite: 10,
				total: 180,
			},
			cost: 0.012,
			contextUsage: {
				tokens: 1000,
				contextWindow: 200000,
				percent: 0.5,
			},
		});

		expect(metrics).toMatchObject({
			userMessages: 2,
			assistantMessages: 3,
			toolExecutions: 4,
			totalMessages: 9,
			inputTokens: 100,
			outputTokens: 50,
			cacheReadTokens: 20,
			cacheWriteTokens: 10,
			totalTokens: 180,
			estimatedCostUsd: 0.012,
			contextTokens: 1000,
			contextWindow: 200000,
			contextPercent: 0.5,
			contextRemaining: 199000,
		});
	});
});
