import { createEnvelope } from "@pi-lan-hub/protocol";
import {
	applyBrowserMessage,
	createDemoState,
	isSessionActive,
	selectSessionTabs,
	truncateLabel,
} from "@pi-lan-hub/shared";

describe("shared app state reducer", () => {
	it("applies session events and keeps timeline preview updated", () => {
		const initial = createDemoState();
		const next = applyBrowserMessage(
			initial,
			createEnvelope("session.event", {
				sessionInstanceId: "demo-session-readonly",
				event: {
					kind: "message.delta" as const,
					ts: Date.now(),
					messageId: "a2",
					delta: " Added more detail.",
					text: "## Auth refactor\n\nAdded more detail.",
				},
			}),
		);
		expect(next.timelines["demo-session-readonly"]?.find((item) => item.id === "a2")?.text).toContain(
			"Added more detail",
		);
	});

	it("selects one non-archived tab per project and harness and sorts active sessions first", () => {
		const initial = createDemoState();
		const tabs = selectSessionTabs(initial.sessions);
		expect(tabs).toHaveLength(4);
		expect(tabs[0]?.sessionInstanceId).toBe("demo-session-attached");
		expect(isSessionActive(tabs[0]!)).toBe(true);
		expect(tabs.map((session) => session.sessionInstanceId)).toEqual([
			"demo-session-attached",
			"demo-session-readonly",
			"demo-session-readonly-pi",
			"demo-session-long-project",
		]);
	});

	it("truncates long session tab labels", () => {
		expect(truncateLabel("super-long-project-name-for-mobile-testing", 18)).toBe("super-long-projec…");
	});

	it("applies command results", () => {
		const initial = createDemoState();
		const stateWithCommand = applyBrowserMessage(
			initial,
			createEnvelope("command.record", {
				requestId: "cmd-1",
				sessionInstanceId: "demo-session-readonly",
				issuedAt: Date.now(),
				origin: "web" as const,
				mode: "normal" as const,
				text: "continue",
				transport: "rpc" as const,
				status: "pending" as const,
			}),
		);
		const finalState = applyBrowserMessage(
			stateWithCommand,
			createEnvelope("command.result", {
				requestId: "cmd-1",
				sessionInstanceId: "demo-session-readonly",
				success: true,
				transport: "rpc" as const,
			}),
		);
		expect(finalState.commands["cmd-1"]?.status).toBe("ack");
	});
});
