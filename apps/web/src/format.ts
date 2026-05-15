import type { PromptMode, SessionRecord, TimelineItem } from "@pi-lan-hub/protocol";
import { isSessionActive } from "@pi-lan-hub/shared/browser";

export function relativeTime(ts?: number) {
	if (!ts) return "never";
	const delta = Math.max(0, Date.now() - ts);
	if (delta < 10_000) return `${Math.round(delta / 1000)}s ago`;
	if (delta < 60_000) return `${Math.round(delta / 1000)}s ago`;
	if (delta < 3_600_000) return `${Math.round(delta / 60_000)}m ago`;
	if (delta < 86_400_000) return `${Math.round(delta / 3_600_000)}h ago`;
	return `${Math.round(delta / 86_400_000)}d ago`;
}

export function compactNumber(value: number | null | undefined) {
	if (value == null) return "--";
	return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function formatUsd(value: number | null | undefined) {
	if (value == null) return "$--";
	return value === 0 ? "$0.000" : `$${value.toFixed(3)}`;
}

export function statusClass(status: string) {
	switch (status) {
		case "connected":
		case "attached":
			return "green";
		case "busy":
		case "reconnecting":
			return "purple";
		case "error":
		case "offline":
			return "red";
		default:
			return "gray";
	}
}

export function itemStatusClass(item: TimelineItem) {
	switch (item.status) {
		case "streaming":
			return "purple";
		case "error":
			return "red";
		case "warning":
			return "amber";
		case "done":
			return "green";
		default:
			return "gray";
	}
}

export function defaultMode(session: SessionRecord): PromptMode {
	return session.isStreaming ? "steer" : "normal";
}

export function sessionSubtitle(session: SessionRecord) {
	return session.sessionName
		? `${session.sessionName} · ${relativeTime(session.createdAt)}`
		: relativeTime(session.createdAt);
}

export function activeTone(session: SessionRecord) {
	return isSessionActive(session) ? "purple" : "gray";
}

export function messageTitle(item: TimelineItem) {
	if (item.kind === "user_message") return "You";
	if (item.kind === "assistant_message") return item.partial ? "Assistant · live" : "Assistant";
	if (item.kind === "tool_execution") return item.title ?? item.toolName ?? "Tool";
	if (item.kind === "status_note") return "Status";
	return "System";
}

export function compactControlState(session: SessionRecord) {
	if (session.status === "offline") return "off";
	if (session.controlState === "attached") return session.isStreaming ? "busy" : "att";
	return "ro";
}

export function modeDescription(mode: PromptMode) {
	if (mode === "steer") return "Steer sends guidance into the active agent loop.";
	if (mode === "followUp") return "Follow-up queues the instruction after the current loop.";
	return "Normal starts a new prompt when the attached session is idle.";
}
