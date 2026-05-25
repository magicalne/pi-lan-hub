import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type {
	FileEntry,
	SessionEntry,
	SessionHeader,
	SessionInfo,
} from "@oh-my-pi/pi-coding-agent/session/session-manager";
import type {
	QueueStateSource,
	SessionHarness,
	SessionMetrics,
	SessionRecord,
	TimelineItem,
} from "@pi-lan-hub/protocol";
import { clampTimeline, isArchivedSessionName, latestTimelinePreview, projectNameFromCwd } from "@pi-lan-hub/shared";

type MessageLike = {
	role?: string;
	content?: unknown;
	timestamp?: number;
	responseId?: string;
	toolCallId?: string;
	toolName?: string;
	isError?: boolean;
	stopReason?: string;
	usage?: {
		input?: number;
		output?: number;
		cacheRead?: number;
		cacheWrite?: number;
		totalTokens?: number;
		cost?: {
			total?: number;
		};
	};
};

export type SessionControllerOverlay = {
	agentRuntimeId: string;
	sessionFile?: string;
	sessionId?: string;
	sessionName?: string;
	model?: string;
	thinkingLevel?: string;
	isStreaming: boolean;
	queueSteerCount: number;
	queueFollowUpCount: number;
	queueStateSource: QueueStateSource;
	lastEventAt: number;
	warnings: string[];
	metrics: SessionMetrics;
};

export type SessionSnapshotContext = {
	harness: SessionHarness;
	overlay?: SessionControllerOverlay;
	contextWindow?: number | null;
	gitBranch?: string;
};

export type DiscoveredHarnessSession = {
	harness: SessionHarness;
	info: SessionInfo;
};

function textBlocks(value: unknown): string {
	if (!Array.isArray(value)) return "";
	return value
		.filter((item): item is { type?: string; text?: string } => Boolean(item && typeof item === "object"))
		.filter((item) => item.type === "text")
		.map((item) => item.text ?? "")
		.join("\n");
}

function thinkingBlocks(value: unknown): string {
	if (!Array.isArray(value)) return "";
	return value
		.filter((item): item is { type?: string; thinking?: string } => Boolean(item && typeof item === "object"))
		.filter((item) => item.type === "thinking")
		.map((item) => item.thinking ?? "")
		.join("\n\n");
}

export function textFromAgentMessage(message: MessageLike): string {
	if (message.role === "user") {
		if (typeof message.content === "string") return message.content;
		return textBlocks(message.content);
	}
	return textBlocks(message.content);
}

export function thinkingFromAgentMessage(message: MessageLike): string {
	if (message.role !== "assistant") return "";
	return thinkingBlocks(message.content);
}

export function sessionInstanceIdForFile(deviceId: string, sessionFile: string): string {
	return `file__${deviceId}__${Buffer.from(sessionFile).toString("base64url")}`;
}

function messageId(message: MessageLike): string {
	if (message.role === "assistant") {
		return `assistant:${message.responseId ?? message.timestamp ?? crypto.randomUUID()}`;
	}
	if (message.role === "toolResult") {
		return `tool:${message.toolCallId ?? message.timestamp ?? crypto.randomUUID()}`;
	}
	if (message.role === "custom") {
		return `custom:${message.timestamp ?? crypto.randomUUID()}`;
	}
	return `user:${message.timestamp ?? crypto.randomUUID()}`;
}

export function deriveLatestModel(entries: SessionEntry[]): string | undefined {
	for (let index = entries.length - 1; index >= 0; index -= 1) {
		const entry = entries[index];
		if (entry?.type === "model_change") {
			return entry.model;
		}
	}
	return undefined;
}

export function deriveLatestThinkingLevel(entries: SessionEntry[]): string | undefined {
	for (let index = entries.length - 1; index >= 0; index -= 1) {
		const entry = entries[index];
		if (entry?.type === "thinking_level_change") {
			return entry.thinkingLevel ?? undefined;
		}
	}
	return undefined;
}

export function timelineFromEntries(sessionInstanceId: string, entries: SessionEntry[]): TimelineItem[] {
	const items: TimelineItem[] = [];

	for (const entry of entries) {
		switch (entry.type) {
			case "message": {
				const current = entry.message as MessageLike;
				if (current.role === "user") {
					items.push({
						id: messageId(current),
						sessionInstanceId,
						ts: current.timestamp ?? Date.parse(entry.timestamp),
						kind: "user_message",
						role: "user",
						text: textFromAgentMessage(current),
						status: "done",
						partial: false,
					});
					break;
				}
				if (current.role === "assistant") {
					const thinking = thinkingFromAgentMessage(current);
					items.push({
						id: messageId(current),
						sessionInstanceId,
						ts: current.timestamp ?? Date.parse(entry.timestamp),
						kind: "assistant_message",
						role: "assistant",
						text: textFromAgentMessage(current),
						thinking: thinking || undefined,
						status: current.stopReason === "error" ? "error" : "done",
						partial: false,
					});
					break;
				}
				if (current.role === "toolResult") {
					items.push({
						id: `tool:${current.toolCallId ?? entry.id}`,
						sessionInstanceId,
						ts: current.timestamp ?? Date.parse(entry.timestamp),
						kind: "tool_execution",
						role: "tool",
						title: current.toolName,
						toolCallId: current.toolCallId,
						toolName: current.toolName,
						text: textFromAgentMessage(current),
						status: current.isError ? "error" : "done",
						partial: false,
					});
					break;
				}
				if (current.role === "custom") {
					const text = textFromAgentMessage(current);
					if (text.trim()) {
						items.push({
							id: messageId(current),
							sessionInstanceId,
							ts: current.timestamp ?? Date.parse(entry.timestamp),
							kind: "system_note",
							role: "system",
							text,
							status: "info",
							partial: false,
						});
					}
				}
				break;
			}
			case "branch_summary":
				items.push({
					id: `branch-summary:${entry.id}`,
					sessionInstanceId,
					ts: Date.parse(entry.timestamp),
					kind: "status_note",
					role: "system",
					text: entry.summary,
					status: "info",
					partial: false,
				});
				break;
			case "compaction":
				items.push({
					id: `compaction:${entry.id}`,
					sessionInstanceId,
					ts: Date.parse(entry.timestamp),
					kind: "status_note",
					role: "system",
					text: entry.summary,
					status: "info",
					partial: false,
				});
				break;
			case "custom_message":
				if (entry.display) {
					items.push({
						id: `custom-message:${entry.id}`,
						sessionInstanceId,
						ts: Date.parse(entry.timestamp),
						kind: "system_note",
						role: "system",
						text: typeof entry.content === "string" ? entry.content : textBlocks(entry.content),
						status: "info",
						partial: false,
					});
				}
				break;
			default:
				break;
		}
	}

	return clampTimeline(items, 120);
}

export function deriveSessionMetrics(
	entries: SessionEntry[],
	contextWindow?: number | null,
	gitBranch?: string,
): SessionMetrics {
	let userMessages = 0;
	let assistantMessages = 0;
	let toolExecutions = 0;
	let inputTokens = 0;
	let outputTokens = 0;
	let cacheReadTokens = 0;
	let cacheWriteTokens = 0;
	let totalTokens = 0;
	let estimatedCostUsd = 0;

	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const message = entry.message as MessageLike;
		if (message.role === "user") {
			userMessages += 1;
			continue;
		}
		if (message.role === "assistant") {
			assistantMessages += 1;
			inputTokens += message.usage?.input ?? 0;
			outputTokens += message.usage?.output ?? 0;
			cacheReadTokens += message.usage?.cacheRead ?? 0;
			cacheWriteTokens += message.usage?.cacheWrite ?? 0;
			totalTokens += message.usage?.totalTokens ?? 0;
			estimatedCostUsd += message.usage?.cost?.total ?? 0;
			continue;
		}
		if (message.role === "toolResult") {
			toolExecutions += 1;
		}
	}

	return {
		userMessages,
		assistantMessages,
		toolExecutions,
		totalMessages: userMessages + assistantMessages + toolExecutions,
		inputTokens,
		outputTokens,
		cacheReadTokens,
		cacheWriteTokens,
		totalTokens,
		estimatedCostUsd,
		contextTokens: null,
		contextWindow: contextWindow ?? null,
		contextPercent: null,
		contextRemaining: null,
		gitBranch,
	};
}

function isSessionHeader(entry: FileEntry | undefined): entry is SessionHeader {
	return entry?.type === "session" && typeof entry.id === "string" && typeof entry.cwd === "string";
}

function firstUserMessage(entries: SessionEntry[]): string {
	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const message = entry.message as MessageLike;
		if (message.role === "user") {
			return textFromAgentMessage(message);
		}
	}
	return "";
}

function combinedMessageText(entries: SessionEntry[]): string {
	return entries
		.filter((entry): entry is Extract<SessionEntry, { type: "message" }> => entry.type === "message")
		.map((entry) => textFromAgentMessage(entry.message as MessageLike))
		.filter(Boolean)
		.join("\n\n");
}

function createdDate(header: SessionHeader, fallbackMs: number): Date {
	const timestamp = Date.parse(header.timestamp);
	return new Date(Number.isNaN(timestamp) ? fallbackMs : timestamp);
}

async function listSessionFiles(sessionRoot: string): Promise<string[]> {
	try {
		const harnessDirs = await readdir(sessionRoot, { withFileTypes: true });
		const perProjectFiles = await Promise.all(
			harnessDirs
				.filter((entry) => entry.isDirectory())
				.map(async (entry) => {
					const projectRoot = resolve(join(sessionRoot, entry.name));
					const files = await readdir(projectRoot, { withFileTypes: true });
					return files
						.filter((file) => file.isFile() && file.name.endsWith(".jsonl"))
						.map((file) => join(projectRoot, file.name));
				}),
		);
		return perProjectFiles.flat();
	} catch {
		return [];
	}
}

export async function listHarnessSessions(
	harness: DiscoveredHarnessSession["harness"] & { sessionRoot: string },
): Promise<DiscoveredHarnessSession[]> {
	const { loadEntriesFromFile } = await import("@oh-my-pi/pi-coding-agent/session/session-manager");
	const files = await listSessionFiles(harness.sessionRoot);
	const discovered = await Promise.all<DiscoveredHarnessSession | undefined>(
		files.map(async (filePath) => {
			try {
				const fileEntries = (await loadEntriesFromFile(filePath)) as FileEntry[];
				const header = fileEntries[0];
				if (!isSessionHeader(header)) return undefined;
				const entries = fileEntries.slice(1) as SessionEntry[];
				const fileStat = await stat(filePath);
				const messageCount = entries.filter((entry) => entry.type === "message").length;
				const info: SessionInfo = {
					path: filePath,
					id: header.id,
					cwd: header.cwd,
					title: header.title,
					created: createdDate(header, fileStat.mtimeMs),
					modified: fileStat.mtime,
					messageCount,
					size: fileStat.size,
					firstMessage: firstUserMessage(entries),
					allMessagesText: combinedMessageText(entries),
				};
				return {
					harness: {
						id: harness.id,
						label: harness.label,
					},
					info,
				};
			} catch {
				return undefined;
			}
		}),
	);
	return discovered
		.filter((entry): entry is DiscoveredHarnessSession => entry !== undefined)
		.sort((a, b) => b.info.modified.getTime() - a.info.modified.getTime());
}

export async function openSessionSnapshot(
	deviceId: string,
	info: SessionInfo,
	context: SessionSnapshotContext,
): Promise<{ session: SessionRecord; timeline: TimelineItem[] }> {
	const { loadEntriesFromFile } = await import("@oh-my-pi/pi-coding-agent/session/session-manager");
	const fileEntries = (await loadEntriesFromFile(info.path)) as FileEntry[];
	const entries = (isSessionHeader(fileEntries[0]) ? fileEntries.slice(1) : []) as SessionEntry[];
	const sessionInstanceId = sessionInstanceIdForFile(deviceId, info.path);
	const timeline = timelineFromEntries(sessionInstanceId, entries);
	const lastPreview = context.overlay?.isStreaming
		? (context.overlay.warnings.at(-1) ?? latestTimelinePreview(timeline))
		: latestTimelinePreview(timeline);
	const baseModel = deriveLatestModel(entries);
	const baseThinkingLevel = deriveLatestThinkingLevel(entries);
	const attached = Boolean(context.overlay);
	const fileMetrics = deriveSessionMetrics(entries, context.contextWindow, context.gitBranch);
	const metrics: SessionMetrics = context.overlay
		? {
				...fileMetrics,
				...context.overlay.metrics,
				gitBranch: context.overlay.metrics.gitBranch ?? context.gitBranch,
			}
		: fileMetrics;
	const sessionName = context.overlay?.sessionName ?? info.title;

	return {
		session: {
			sessionInstanceId,
			agentRuntimeId: context.overlay?.agentRuntimeId ?? sessionInstanceId,
			deviceId,
			harness: context.harness,
			cwd: info.cwd,
			projectName: projectNameFromCwd(info.cwd),
			sessionId: context.overlay?.sessionId ?? info.id,
			sessionFile: info.path,
			sessionName,
			archived: isArchivedSessionName(sessionName),
			model: context.overlay?.model ?? baseModel,
			thinkingLevel: context.overlay?.thinkingLevel ?? baseThinkingLevel,
			isStreaming: context.overlay?.isStreaming ?? false,
			queueSteerCount: context.overlay?.queueSteerCount ?? 0,
			queueFollowUpCount: context.overlay?.queueFollowUpCount ?? 0,
			queueStateSource: context.overlay?.queueStateSource ?? "unknown",
			controlState: attached ? "attached" : "read-only",
			capabilities: {
				fileBacked: true,
				sdkAttached: false,
				rpcAttached: attached,
				readOnly: !attached,
				promptControl: attached,
				liveEvents: attached,
				structured: attached,
				degraded: false,
			},
			metrics,
			createdAt: info.created.getTime(),
			modifiedAt: info.modified.getTime(),
			lastEventAt: Math.max(info.modified.getTime(), context.overlay?.lastEventAt ?? info.modified.getTime()),
			status: attached ? "attached" : "available",
			source: attached ? "rpc" : "filesystem",
			lastPreview: lastPreview ?? info.firstMessage,
			warnings: context.overlay?.warnings ?? [],
		},
		timeline,
	};
}
