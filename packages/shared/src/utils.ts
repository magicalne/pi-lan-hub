import type { Message, ToolResultMessage } from "@oh-my-pi/pi-ai";
import type { ProjectRuntimeSummary, ProjectSummary, SessionRecord, TimelineItem } from "@pi-lan-hub/protocol";

const RUNTIME_SORT_ORDER = new Map([
	["omp", 0],
	["pi", 1],
]);
const ACTIVE_SESSION_WINDOW_MS = 15 * 60_000;
const ARCHIVED_SESSION_NAME_PATTERN = /^(archive|archived)[/:]/i;

export function projectNameFromCwd(cwd: string): string {
	const parts = cwd.split("/").filter(Boolean);
	return parts.at(-1) ?? cwd;
}

export function abbreviatePath(path: string, maxSegments = 3): string {
	const parts = path.split("/").filter(Boolean);
	if (parts.length <= maxSegments) {
		return path.startsWith("/") ? `/${parts.join("/")}` : parts.join("/");
	}
	return `${path.startsWith("/") ? "/" : ""}…/${parts.slice(-maxSegments).join("/")}`;
}

export function truncateLabel(value: string, max = 22): string {
	if (value.length <= max) return value;
	if (max <= 1) return value.slice(0, max);
	return `${value.slice(0, Math.max(1, max - 1))}…`;
}

export function sessionActivityTs(session: SessionRecord): number {
	return Math.max(session.lastEventAt ?? 0, session.modifiedAt ?? 0);
}

export function sessionVisibleTs(session: SessionRecord): number {
	return Math.max(session.lastEventAt ?? 0, session.modifiedAt ?? 0, session.createdAt ?? 0);
}

function compareSessionRecency(a: SessionRecord, b: SessionRecord): number {
	const createdDiff = (b.createdAt ?? 0) - (a.createdAt ?? 0);
	if (createdDiff !== 0) return createdDiff;
	const modifiedDiff = (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0);
	if (modifiedDiff !== 0) return modifiedDiff;
	const lastEventDiff = (b.lastEventAt ?? 0) - (a.lastEventAt ?? 0);
	if (lastEventDiff !== 0) return lastEventDiff;
	return a.sessionInstanceId.localeCompare(b.sessionInstanceId);
}

export function isArchivedSessionName(sessionName?: string): boolean {
	return sessionName ? ARCHIVED_SESSION_NAME_PATTERN.test(sessionName.trim()) : false;
}

export function isArchivedSession(session: Pick<SessionRecord, "archived" | "sessionName">): boolean {
	return session.archived || isArchivedSessionName(session.sessionName);
}

export function isSessionActive(session: SessionRecord, now = Date.now()): boolean {
	if (session.status === "offline") return false;
	if (session.controlState === "attached" || session.status === "attached" || session.isStreaming) return true;
	return now - sessionActivityTs(session) <= ACTIVE_SESSION_WINDOW_MS;
}

export function sortSessionTabs(sessions: SessionRecord[], now = Date.now()): SessionRecord[] {
	return [...sessions].sort((a, b) => {
		const activeDiff = Number(isSessionActive(b, now)) - Number(isSessionActive(a, now));
		if (activeDiff !== 0) return activeDiff;
		return compareSessionRecency(a, b);
	});
}

function sessionTabGroupKey(session: Pick<SessionRecord, "cwd" | "projectName" | "harness">): string {
	const projectKey = session.cwd || session.projectName;
	return `${session.harness.id}::${projectKey}`;
}

export function selectSessionTabs(sessions: SessionRecord[], now = Date.now()): SessionRecord[] {
	const latestVisibleByProject = new Map<string, SessionRecord>();

	for (const session of sessions) {
		if (isArchivedSession(session)) continue;
		const projectKey = sessionTabGroupKey(session);
		const current = latestVisibleByProject.get(projectKey);
		if (!current || compareSessionRecency(session, current) < 0) {
			latestVisibleByProject.set(projectKey, session);
		}
	}

	return sortSessionTabs([...latestVisibleByProject.values()], now);
}

function compareProjectRuntimeSummary(a: ProjectRuntimeSummary, b: ProjectRuntimeSummary): number {
	const runtimeDiff =
		(RUNTIME_SORT_ORDER.get(a.runtimeId) ?? Number.MAX_SAFE_INTEGER) -
		(RUNTIME_SORT_ORDER.get(b.runtimeId) ?? Number.MAX_SAFE_INTEGER);
	if (runtimeDiff !== 0) return runtimeDiff;
	const createdDiff = b.createdAt - a.createdAt;
	if (createdDiff !== 0) return createdDiff;
	return a.runtimeId.localeCompare(b.runtimeId);
}

function toProjectRuntimeSummary(session: SessionRecord): ProjectRuntimeSummary {
	return {
		runtimeId: session.harness.id,
		label: session.harness.label,
		sessionInstanceId: session.sessionInstanceId,
		sessionName: session.sessionName,
		controlState: session.controlState,
		status: session.status,
		isStreaming: session.isStreaming,
		createdAt: session.createdAt ?? 0,
		lastActivityAt: sessionVisibleTs(session),
		lastPreview: session.lastPreview,
	};
}

export function selectProjectSummaries(sessions: SessionRecord[], now = Date.now()): ProjectSummary[] {
	const visibleSessions = selectSessionTabs(sessions, now);
	const projects = new Map<
		string,
		{
			project: ProjectSummary;
			active: boolean;
		}
	>();

	for (const session of visibleSessions) {
		const projectKey = session.cwd;
		const runtime = toProjectRuntimeSummary(session);
		const existing = projects.get(projectKey);
		if (!existing) {
			projects.set(projectKey, {
				project: {
					cwd: session.cwd,
					projectName: session.projectName || projectNameFromCwd(session.cwd),
					createdAt: session.createdAt ?? 0,
					lastActivityAt: runtime.lastActivityAt,
					runtimes: [runtime],
				},
				active: isSessionActive(session, now),
			});
			continue;
		}
		existing.project.runtimes.push(runtime);
		existing.project.createdAt = Math.max(existing.project.createdAt, session.createdAt ?? 0);
		existing.project.lastActivityAt = Math.max(existing.project.lastActivityAt, runtime.lastActivityAt);
		existing.active = existing.active || isSessionActive(session, now);
	}

	return [...projects.values()]
		.map(({ project, active }) => ({
			project: {
				...project,
				runtimes: [...project.runtimes].sort(compareProjectRuntimeSummary),
			},
			active,
		}))
		.sort((a, b) => {
			const activeDiff = Number(b.active) - Number(a.active);
			if (activeDiff !== 0) return activeDiff;
			const activityDiff = b.project.lastActivityAt - a.project.lastActivityAt;
			if (activityDiff !== 0) return activityDiff;
			const createdDiff = b.project.createdAt - a.project.createdAt;
			if (createdDiff !== 0) return createdDiff;
			return a.project.cwd.localeCompare(b.project.cwd);
		})
		.map(({ project }) => project);
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape matching requires ESC and BEL ranges.
const ANSI_CSI_PATTERN = /\u001b\[[0-9;?]*[ -\/]*[@-~]/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape matching requires ESC and BEL ranges.
const ANSI_OSC_PATTERN = /\u001b\][^\u0007]*(\u0007|\u001b\\)/g;

export function stripAnsi(input: string): string {
	return input.replace(ANSI_CSI_PATTERN, "").replace(ANSI_OSC_PATTERN, "");
}

function textFromContent(content: Message["content"] | ToolResultMessage["content"]): string {
	if (typeof content === "string") return content;
	return content
		.filter((item): item is { type: "text"; text: string } => item.type === "text" && typeof item.text === "string")
		.map((item) => item.text)
		.join("\n");
}

export function textFromMessage(message: Message): string {
	return textFromContent(message.content);
}

export function textFromToolResult(toolResult: ToolResultMessage): string {
	return textFromContent(toolResult.content);
}

export function capabilitiesToLabels(session: SessionRecord, now = Date.now()): string[] {
	const labels: string[] = [];
	if (session.capabilities.fileBacked) labels.push("file-backed");
	if (session.controlState === "attached" || session.capabilities.rpcAttached) labels.push("rpc-attached");
	else if (session.capabilities.sdkAttached) labels.push("sdk-attached");
	if (session.controlState === "read-only" || session.capabilities.readOnly) labels.push("read-only");
	if (session.isStreaming) labels.push("busy");
	if (session.status === "offline" || now - session.modifiedAt > 3_600_000) labels.push("stale");
	return Array.from(new Set(labels));
}

export function sessionPrimaryStatus(session: SessionRecord): "read-only" | "attached" | "busy" | "offline" {
	if (session.status === "offline") return "offline";
	if (session.controlState === "attached") return session.isStreaming ? "busy" : "attached";
	return "read-only";
}

export function latestTimelinePreview(items: TimelineItem[]): string | undefined {
	for (let index = items.length - 1; index >= 0; index -= 1) {
		const item = items[index];
		if (item?.text?.trim()) return item.text.trim();
		if (item?.title?.trim()) return item.title.trim();
	}
	return undefined;
}

export function clampTimeline(items: TimelineItem[], max = 300): TimelineItem[] {
	if (items.length <= max) return items;
	return items.slice(items.length - max);
}

export function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export function toJson(data: unknown): string {
	return JSON.stringify(data);
}
