import { chmod, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { NormalizedSessionEvent } from "@pi-lan-hub/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { createRpcSessionController } from "../../apps/node/src/rpc-controller.ts";
import type { SessionControllerOverlay } from "../../apps/node/src/session-catalog.ts";
import { makeTempDir, removeTempDir, waitFor } from "../helpers.ts";

const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
	while (cleanup.length) {
		const dispose = cleanup.pop();
		if (dispose) await dispose();
	}
});

async function createFakePiCommand(dir: string) {
	const fakePi = join(dir, "fake-pi");
	const fakePiScript = join(dir, "fake-pi.mjs");
	await symlink(process.execPath, join(dir, "node"));
	await writeFile(
		fakePi,
		`#!/usr/bin/env node
import ${JSON.stringify(fakePiScript)};
`,
		"utf8",
	);
	await chmod(fakePi, 0o755);
	await writeFile(
		fakePiScript,
		`
import { StringDecoder } from "node:string_decoder";
let buffer = "";
let thinkingLevel = "medium";
const anthropicModel = { provider: "anthropic", id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", contextWindow: 200000, reasoning: true };
const openAiModel = { provider: "openai", id: "gpt-5.4", name: "GPT-5.4", contextWindow: 400000, reasoning: true, thinkingLevelMap: { xhigh: "max" } };
let model = { ...anthropicModel };
let isStreaming = false;
let sessionFile = "/tmp/session.jsonl";
let sessionName = "fake";
function send(value) { process.stdout.write(JSON.stringify(value) + "\\n"); }
function handle(command) {
  const response = (data) => send({ id: command.id, type: "response", command: command.type, success: true, data });
  if (command.type === "get_state") return response({ model, thinkingLevel, isStreaming, sessionFile, sessionId: "fake", sessionName });
  if (command.type === "get_session_stats") return response({ userMessages: 1, assistantMessages: 1, toolResults: 1, totalMessages: 3, tokens: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, total: 150 }, cost: 0.001, contextUsage: { tokens: 150, contextWindow: model.contextWindow, percent: 0.075 } });
  if (command.type === "get_available_models") return response({ models: [anthropicModel, openAiModel] });
  if (command.type === "get_commands") return response({ commands: [{ name: "review", description: "Review", source: "prompt" }, { name: "skill:browser-tools", description: "Browser", source: "skill" }, { name: "ask-user", description: "Ask", source: "extension" }] });
  if (command.type === "set_model") { model = command.provider === "openai" ? { ...openAiModel } : { ...anthropicModel, provider: command.provider, id: command.modelId, name: command.modelId }; return response(model); }
  if (command.type === "set_thinking_level") { thinkingLevel = command.level; return response(null); }
  if (command.type === "compact") { send({ type: "compaction_start", reason: "manual" }); const result = { summary: command.customInstructions || "Compact summary", firstKeptEntryId: "entry-1", tokensBefore: 150 }; send({ type: "compaction_end", reason: "manual", result, aborted: false, willRetry: false }); return response(result); }
  if (command.type === "new_session") { sessionFile = "/tmp/new-session.jsonl"; sessionName = "new fake"; return response({ cancelled: false }); }
  if (command.type === "set_session_name") { sessionName = command.name; return response(null); }
  if (command.type === "export_html") return response({ path: command.outputPath || "/tmp/session.html" });
  if (command.type === "clone") { sessionFile = "/tmp/clone-session.jsonl"; return response({ cancelled: false }); }
  if (command.type === "fork") { sessionFile = "/tmp/fork-session.jsonl"; return response({ text: "original prompt", cancelled: false }); }
  if (command.type === "abort") { isStreaming = false; return response(null); }
  if (command.type === "prompt" || command.type === "steer" || command.type === "follow_up") {
    response(null);
    isStreaming = true;
    const message = { role: "assistant", content: [{ type: "text", text: "" }], responseId: "resp-1", timestamp: Date.now(), stopReason: "stop" };
    send({ type: "agent_start" });
    send({ type: "message_start", message });
    message.content[0].text = "RPC reply";
    send({ type: "message_update", message, assistantMessageEvent: { type: "text_delta", delta: "RPC reply" } });
    send({ type: "message_end", message });
    isStreaming = false;
    send({ type: "agent_end", messages: [message] });
    return;
  }
  send({ id: command.id, type: "response", command: command.type, success: false, error: "unknown command" });
}
const decoder = new StringDecoder("utf8");
process.stdin.on("data", (chunk) => {
  buffer += decoder.write(chunk);
  while (true) {
    const index = buffer.indexOf("\\n");
    if (index === -1) break;
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (line) handle(JSON.parse(line));
  }
});
`,
		"utf8",
	);
	return fakePi;
}

describe("pi RPC controller subprocess integration", () => {
	it("attaches to a pi RPC process, reads helpers, sends prompts, switches models, and aborts", async () => {
		const dir = await makeTempDir("pi-lan-rpc-controller-");
		cleanup.push(() => removeTempDir(dir));
		const piCommand = await createFakePiCommand(dir);
		const previousPath = process.env.PATH;
		process.env.PATH = "/usr/bin:/bin";
		try {
			await writeFile(
				join(dir, "config.yml"),
				`${JSON.stringify(
					{
						enabledModels: ["openai/gpt-5.4", "deepseek/deepseek-v4-pro"],
						modelRoles: { default: "openai/gpt-5.4" },
					},
					null,
					2,
				)}\n`,
				"utf8",
			);
			const events: NormalizedSessionEvent[] = [];
			const overlays: SessionControllerOverlay[] = [];
			const controller = await createRpcSessionController({
				sessionFile: "/tmp/session.jsonl",
				cwd: dir,
				agentDir: dir,
				agentCommand: piCommand,
				loadExtensions: true,
				onEvent: (event) => events.push(event),
				onState: (overlay) => overlays.push(overlay),
			});
			cleanup.push(() => controller.dispose());

			expect(controller.getOverlay()).toMatchObject({
				agentRuntimeId: "rpc::/tmp/session.jsonl",
				sessionFile: "/tmp/session.jsonl",
				model: "anthropic/claude-sonnet-4-5",
				thinkingLevel: "medium",
				queueStateSource: "authoritative",
			});
			expect(controller.getOverlay().metrics.contextWindow).toBe(200000);

			const helpers = await controller.getHelpers();
			expect(helpers.models).toEqual([
				expect.objectContaining({
					provider: "openai",
					modelId: "gpt-5.4",
					label: "GPT-5.4",
					selected: false,
					selectable: true,
					settingsRef: "openai/gpt-5.4",
				}),
				expect.objectContaining({
					provider: "deepseek",
					modelId: "deepseek-v4-pro",
					selectable: false,
					settingsRef: "deepseek/deepseek-v4-pro",
					unavailableReason: "Listed in settings.json but not found in the current runtime model registry.",
				}),
			]);
			expect(helpers.thinkingLevels).toEqual(["off", "minimal", "low", "medium", "high"]);
			expect(helpers.nativeCommands.map((command) => command.insertText)).toContain("/new ");
			expect(helpers.nativeCommands.map((command) => command.insertText)).toContain("/compact ");
			expect(helpers.slashCommands.map((command) => command.insertText)).toEqual(["/review ", "/ask-user "]);
			expect(helpers.skills[0]?.insertText).toBe("/skill:browser-tools ");

			await expect(controller.setThinkingLevel("high")).resolves.toMatchObject({ success: true });
			await waitFor(() => controller.getOverlay().thinkingLevel === "high");

			await expect(controller.setModel("openai", "gpt-5.4")).resolves.toMatchObject({ success: true });
			await waitFor(() => controller.getOverlay().model === "openai/gpt-5.4");
			const openAiHelpers = await controller.getHelpers();
			expect(openAiHelpers.thinkingLevels).toContain("xhigh");

			await expect(controller.runNativeCommand("compact", "Focus on code changes")).resolves.toMatchObject({
				success: true,
			});
			await waitFor(() =>
				events.some((event) => event.kind === "note" && event.text?.includes("Compaction completed")),
			);

			await expect(controller.runNativeCommand("new", "")).resolves.toMatchObject({ success: true });
			await waitFor(() => controller.getOverlay().sessionFile === "/tmp/new-session.jsonl");
			await expect(controller.prompt("normal", "continue")).resolves.toMatchObject({ success: true });
			await waitFor(() => events.some((event) => event.kind === "message.delta" && event.text?.includes("RPC reply")));
			await expect(controller.abort()).resolves.toMatchObject({ success: true });
			expect(overlays.length).toBeGreaterThan(0);
		} finally {
			process.env.PATH = previousPath;
		}
	});
});
