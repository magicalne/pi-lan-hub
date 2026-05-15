/** @vitest-environment jsdom */

import { createDemoState } from "@pi-lan-hub/shared";
import { render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBrowserConnection } from "../../apps/web/src/useBrowserConnection.ts";

class MockWebSocket {
	static instances: MockWebSocket[] = [];
	readonly listeners = new Map<string, Array<(event?: { data?: string }) => void>>();
	readyState = 0;

	constructor(readonly url: string) {
		MockWebSocket.instances.push(this);
	}

	addEventListener(type: string, listener: (event?: { data?: string }) => void) {
		const current = this.listeners.get(type) ?? [];
		current.push(listener);
		this.listeners.set(type, current);
	}

	close() {
		this.readyState = 3;
		this.emit("close");
	}

	emit(type: string, event?: { data?: string }) {
		for (const listener of this.listeners.get(type) ?? []) {
			listener(event);
		}
	}
}

const immediateReconnectDelay = () => 0;

function ConnectionProbe() {
	const { state, serverStatus, connectionError } = useBrowserConnection({ reconnectDelayMs: immediateReconnectDelay });
	return (
		<div>
			<div data-testid="status">{serverStatus}</div>
			<div data-testid="session-count">{state.sessions.length}</div>
			<div data-testid="connection-error">{connectionError ?? ""}</div>
		</div>
	);
}

describe("useBrowserConnection", () => {
	beforeEach(() => {
		MockWebSocket.instances = [];
		vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("reconnects after the websocket closes and rebootsraps state", async () => {
		const bootstrap = createDemoState();
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => bootstrap,
		});
		vi.stubGlobal("fetch", fetchMock);

		render(<ConnectionProbe />);

		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		expect(MockWebSocket.instances).toHaveLength(1);

		act(() => {
			MockWebSocket.instances[0]!.emit("open");
		});
		await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("connected"));
		await waitFor(() =>
			expect(screen.getByTestId("session-count").textContent).toBe(String(bootstrap.sessions.length)),
		);

		act(() => {
			MockWebSocket.instances[0]!.emit("close");
		});
		await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("reconnecting"));

		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		expect(MockWebSocket.instances).toHaveLength(2);

		act(() => {
			MockWebSocket.instances[1]!.emit("open");
		});
		await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("connected"));
		await waitFor(() => expect(screen.getByTestId("connection-error").textContent).toBe(""));
	});
});
