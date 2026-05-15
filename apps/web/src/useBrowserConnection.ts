import { BrowserWsMessageSchema } from "@pi-lan-hub/protocol";
import { type AppState, applyBrowserMessage, createEmptyState } from "@pi-lan-hub/shared/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { type ServerStatus, actionError, apiFetch, wsUrl } from "./api.ts";

const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 10_000;

function reconnectDelayMs(attempt: number): number {
	return Math.min(INITIAL_RECONNECT_DELAY_MS * 2 ** Math.max(0, attempt), MAX_RECONNECT_DELAY_MS);
}

export function useBrowserConnection(options: { reconnectDelayMs?: (attempt: number) => number } = {}) {
	const [state, setState] = useState<AppState>(createEmptyState());
	const [serverStatus, setServerStatus] = useState<ServerStatus>("connecting");
	const [connectionError, setConnectionError] = useState<string>();
	const wsRef = useRef<WebSocket | null>(null);
	const reconnectTimerRef = useRef<number | null>(null);
	const reconnectAttemptRef = useRef(0);
	const disposedRef = useRef(false);
	const connectRef = useRef<((reason: "initial" | "reconnect") => Promise<void>) | null>(null);

	const clearReconnectTimer = useCallback(() => {
		if (reconnectTimerRef.current == null) return;
		window.clearTimeout(reconnectTimerRef.current);
		reconnectTimerRef.current = null;
	}, []);

	const scheduleReconnect = useCallback(
		(message?: string) => {
			if (disposedRef.current) return;
			if (message) {
				setConnectionError(message);
			}
			clearReconnectTimer();
			setServerStatus("reconnecting");
			const delay = (options.reconnectDelayMs ?? reconnectDelayMs)(reconnectAttemptRef.current);
			reconnectAttemptRef.current += 1;
			reconnectTimerRef.current = window.setTimeout(() => {
				void connectRef.current?.("reconnect");
			}, delay);
		},
		[clearReconnectTimer, options.reconnectDelayMs],
	);

	const connect = useCallback(
		async (reason: "initial" | "reconnect") => {
			if (disposedRef.current) return;
			clearReconnectTimer();
			setServerStatus(reason === "initial" ? "connecting" : "reconnecting");

			try {
				const bootstrap = await apiFetch<AppState>("/api/bootstrap");
				if (disposedRef.current) return;
				setState(bootstrap);
				setConnectionError(undefined);
			} catch (error) {
				if (disposedRef.current) return;
				scheduleReconnect(actionError(error).error);
				return;
			}

			if (disposedRef.current) return;
			const socket = new WebSocket(wsUrl());
			wsRef.current = socket;
			let disconnected = false;
			const handleDisconnect = (message?: string) => {
				if (disconnected || disposedRef.current || wsRef.current !== socket) return;
				disconnected = true;
				wsRef.current = null;
				scheduleReconnect(message);
			};

			socket.addEventListener("open", () => {
				if (disposedRef.current || wsRef.current !== socket) return;
				reconnectAttemptRef.current = 0;
				setConnectionError(undefined);
				setServerStatus("connected");
			});
			socket.addEventListener("close", () => {
				handleDisconnect("Lost live connection to the pi node. Reconnecting…");
			});
			socket.addEventListener("error", () => {
				handleDisconnect("Lost live connection to the pi node. Reconnecting…");
			});
			socket.addEventListener("message", (event) => {
				try {
					const payload = BrowserWsMessageSchema.parse(JSON.parse(String(event.data)));
					setState((current) => applyBrowserMessage(current, payload));
				} catch (wsError) {
					console.error(wsError);
				}
			});
		},
		[clearReconnectTimer, scheduleReconnect],
	);

	useEffect(() => {
		connectRef.current = connect;
	}, [connect]);

	useEffect(() => {
		disposedRef.current = false;
		void connect("initial");
		return () => {
			disposedRef.current = true;
			clearReconnectTimer();
			try {
				wsRef.current?.close();
			} catch {
				// best effort
			}
			wsRef.current = null;
		};
	}, [clearReconnectTimer, connect]);

	return {
		state,
		setState,
		serverStatus,
		connectionError,
	};
}
