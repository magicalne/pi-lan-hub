import type {
	BootstrapState,
	BrowserWsMessage,
	CommandRecord,
	DeviceRecord,
	NormalizedSessionEvent,
	SessionRecord,
	TimelineItem,
} from "@pi-lan-hub/protocol";
import { clampTimeline, latestTimelinePreview, selectProjectSummaries } from "./utils.ts";

export type AppState = BootstrapState;

function withSessions(
	state: AppState,
	sessions: SessionRecord[],
	overrides: Partial<Pick<AppState, "timelines" | "commands">> = {},
): AppState {
	return {
		...state,
		...overrides,
		sessions,
		projects: selectProjectSummaries(sessions),
		meta: { ...state.meta, generatedAt: Date.now() },
	};
}

export function createEmptyState(now = Date.now()): AppState {
	return {
		devices: [],
		projects: [],
		sessions: [],
		timelines: {},
		commands: {},
		meta: {
			serverStartedAt: now,
			generatedAt: now,
		},
	};
}

export function projectBrowserState(state: AppState, now = Date.now()): AppState {
	const projects = selectProjectSummaries(state.sessions, now);
	const visibleIds = new Set(
		projects.flatMap((project) => project.runtimes.map((runtime) => runtime.sessionInstanceId)),
	);
	return {
		...state,
		projects,
		sessions: state.sessions.filter((session) => visibleIds.has(session.sessionInstanceId)),
		timelines: Object.fromEntries(
			Object.entries(state.timelines).filter(([sessionInstanceId]) => visibleIds.has(sessionInstanceId)),
		),
		commands: Object.fromEntries(
			Object.entries(state.commands).filter(([, command]) => visibleIds.has(command.sessionInstanceId)),
		),
	};
}

function replaceById<T extends { [key: string]: unknown }>(items: T[], idKey: keyof T, value: T): T[] {
	const index = items.findIndex((item) => item[idKey] === value[idKey]);
	if (index === -1) return [...items, value];
	const next = [...items];
	next[index] = value;
	return next;
}

export function upsertDevice(state: AppState, device: DeviceRecord): AppState {
	return {
		...state,
		devices: replaceById(state.devices, "deviceId", device),
		meta: { ...state.meta, generatedAt: Date.now() },
	};
}

export function upsertSession(state: AppState, session: SessionRecord): AppState {
	const nextSessions = replaceById(state.sessions, "sessionInstanceId", session);
	const nextTimelines = state.timelines[session.sessionInstanceId]
		? state.timelines
		: { ...state.timelines, [session.sessionInstanceId]: [] };
	return withSessions(state, nextSessions, { timelines: nextTimelines });
}

export function applySessionSnapshot(state: AppState, session: SessionRecord, timeline: TimelineItem[]): AppState {
	const preview = latestTimelinePreview(timeline) ?? session.lastPreview;
	const nextState = upsertSession(state, {
		...session,
		lastPreview: preview,
	});
	return withSessions(nextState, nextState.sessions, {
		timelines: { ...nextState.timelines, [session.sessionInstanceId]: clampTimeline(timeline) },
	});
}

export function removeSession(state: AppState, sessionInstanceId: string): AppState {
	const { [sessionInstanceId]: _removedTimeline, ...nextTimelines } = state.timelines;
	return withSessions(
		state,
		state.sessions.filter((session) => session.sessionInstanceId !== sessionInstanceId),
		{ timelines: nextTimelines },
	);
}

function updateTimelineItem(
	existing: TimelineItem | undefined,
	event: NormalizedSessionEvent,
	sessionInstanceId: string,
): TimelineItem {
	switch (event.kind) {
		case "message.start":
			if (event.role === "tool") {
				return {
					id: event.messageId,
					sessionInstanceId,
					ts: event.ts,
					kind: "tool_execution",
					role: "tool",
					text: event.text ?? existing?.text,
					partial: true,
					status: "streaming",
					meta: event.meta,
				};
			}
			return {
				id: event.messageId,
				sessionInstanceId,
				ts: event.ts,
				kind: event.role === "assistant" ? "assistant_message" : "user_message",
				role: event.role === "assistant" ? "assistant" : "user",
				text: event.text ?? existing?.text,
				thinking: event.thinking ?? existing?.thinking,
				partial: event.role === "assistant",
				status: event.role === "assistant" ? "streaming" : "done",
				meta: event.meta,
			};
		case "message.delta":
			return {
				id: event.messageId,
				sessionInstanceId,
				ts: event.ts,
				kind: existing?.kind ?? "assistant_message",
				role: existing?.role ?? "assistant",
				text: event.text ?? `${existing?.text ?? ""}${event.delta}`,
				thinking: event.thinking ?? existing?.thinking,
				partial: true,
				status: "streaming",
				meta: existing?.meta,
			};
		case "message.end":
			return {
				id: event.messageId,
				sessionInstanceId,
				ts: event.ts,
				kind: existing?.kind ?? "assistant_message",
				role: existing?.role ?? "assistant",
				text: event.text ?? existing?.text,
				thinking: event.thinking ?? existing?.thinking,
				partial: false,
				status: event.status === "error" ? "error" : "done",
				meta: event.meta ?? existing?.meta,
			};
		case "tool.start":
			return {
				id: `tool:${event.toolCallId}`,
				sessionInstanceId,
				ts: event.ts,
				kind: "tool_execution",
				role: "tool",
				title: event.toolName,
				toolCallId: event.toolCallId,
				toolName: event.toolName,
				args: event.args,
				partial: true,
				status: "streaming",
			};
		case "tool.update":
			return {
				id: `tool:${event.toolCallId}`,
				sessionInstanceId,
				ts: event.ts,
				kind: "tool_execution",
				role: "tool",
				title: event.toolName,
				toolCallId: event.toolCallId,
				toolName: event.toolName,
				text: event.partialText ?? existing?.text,
				partial: true,
				status: "streaming",
				meta: event.partialResult ? { partialResult: event.partialResult } : existing?.meta,
			};
		case "tool.end":
			return {
				id: `tool:${event.toolCallId}`,
				sessionInstanceId,
				ts: event.ts,
				kind: "tool_execution",
				role: "tool",
				title: event.toolName,
				toolCallId: event.toolCallId,
				toolName: event.toolName,
				text: event.resultText ?? existing?.text,
				partial: false,
				status: event.isError ? "error" : "done",
				meta: event.result ? { result: event.result } : existing?.meta,
			};
		case "note":
			return {
				id: `${event.noteType}:${event.ts}:${event.text}`,
				sessionInstanceId,
				ts: event.ts,
				kind: event.noteType === "system" ? "system_note" : "status_note",
				role: "system",
				text: event.text,
				status: event.level,
				partial: false,
			};
		case "session.shutdown":
			return {
				id: `shutdown:${event.ts}`,
				sessionInstanceId,
				ts: event.ts,
				kind: "status_note",
				role: "system",
				text: "Session disconnected",
				status: "warning",
				partial: false,
			};
		case "session.state":
			return (
				existing ?? {
					id: `state:${event.ts}`,
					sessionInstanceId,
					ts: event.ts,
					kind: "status_note",
					role: "system",
					text: "Session state updated",
					status: "info",
					partial: false,
				}
			);
	}
}

export function applySessionEvent(state: AppState, sessionInstanceId: string, event: NormalizedSessionEvent): AppState {
	const timelines = state.timelines[sessionInstanceId] ?? [];
	let nextTimeline = timelines;

	if (event.kind !== "session.state") {
		let itemId = `shutdown:${event.ts}`;
		switch (event.kind) {
			case "message.start":
			case "message.delta":
			case "message.end":
				itemId = event.messageId;
				break;
			case "tool.start":
			case "tool.update":
			case "tool.end":
				itemId = `tool:${event.toolCallId}`;
				break;
			case "note":
				itemId = `${event.noteType}:${event.ts}:${event.text}`;
				break;
			case "session.shutdown":
				itemId = `shutdown:${event.ts}`;
				break;
		}
		const existing = timelines.find((item) => item.id === itemId);
		const updated = updateTimelineItem(existing, event, sessionInstanceId);
		nextTimeline = clampTimeline(replaceById(timelines, "id", updated));
	}

	const preview = latestTimelinePreview(nextTimeline);
	const nextSessions = state.sessions.map((item) => {
		if (item.sessionInstanceId !== sessionInstanceId) return item;
		if (event.kind === "session.state") {
			return {
				...item,
				...event.data,
				lastEventAt: event.ts,
				lastPreview: event.data.lastPreview ?? preview ?? item.lastPreview,
			};
		}
		if (event.kind === "session.shutdown") {
			return {
				...item,
				isStreaming: false,
				status: "offline" as const,
				controlState: "read-only" as const,
				capabilities: {
					...item.capabilities,
					sdkAttached: false,
					rpcAttached: false,
					readOnly: true,
					promptControl: false,
					liveEvents: false,
					degraded: true,
				},
				warnings: Array.from(new Set([...(item.warnings ?? []), "Session disconnected"])),
				lastEventAt: event.ts,
				lastPreview: preview ?? item.lastPreview,
			};
		}
		return {
			...item,
			lastEventAt: event.ts,
			lastPreview: preview ?? item.lastPreview,
		};
	});

	return withSessions(state, nextSessions, {
		timelines: { ...state.timelines, [sessionInstanceId]: nextTimeline },
	});
}

export function upsertCommand(state: AppState, command: CommandRecord): AppState {
	return {
		...state,
		commands: { ...state.commands, [command.requestId]: command },
		meta: { ...state.meta, generatedAt: Date.now() },
	};
}

export function applyBrowserMessage(state: AppState, message: BrowserWsMessage): AppState {
	switch (message.type) {
		case "bootstrap":
			return message.payload;
		case "device.upsert":
			return upsertDevice(state, message.payload);
		case "session.upsert":
			return upsertSession(state, message.payload);
		case "session.remove":
			return removeSession(state, message.payload.sessionInstanceId);
		case "session.snapshot":
			return applySessionSnapshot(state, message.payload.session, message.payload.timeline);
		case "session.event":
			return applySessionEvent(state, message.payload.sessionInstanceId, message.payload.event);
		case "command.record":
			return upsertCommand(state, message.payload);
		case "command.result": {
			const current = state.commands[message.payload.requestId];
			if (!current) return state;
			return upsertCommand(state, {
				...current,
				sessionInstanceId: message.payload.sessionInstanceId ?? current.sessionInstanceId,
				status: message.payload.success ? "ack" : "failed",
				transport: message.payload.transport ?? current.transport,
				error: message.payload.error,
			});
		}
	}
}
