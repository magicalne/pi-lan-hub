import { z } from "zod";

export const PROTOCOL_VERSION = 1 as const;

export const PromptModeSchema = z.enum(["normal", "steer", "followUp"]);
export type PromptMode = z.infer<typeof PromptModeSchema>;

export const ThinkingLevelSchema = z.enum(["off", "minimal", "low", "medium", "high", "xhigh"]);
export type ThinkingLevel = z.infer<typeof ThinkingLevelSchema>;
export const NativePiCommandNameSchema = z.enum([
	"new",
	"compact",
	"name",
	"session",
	"fork",
	"clone",
	"export",
	"abort",
]);
export type NativePiCommandName = z.infer<typeof NativePiCommandNameSchema>;

export const SessionStatusSchema = z.enum(["available", "attached", "offline"]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const SessionControlStateSchema = z.enum(["read-only", "attached"]);
export type SessionControlState = z.infer<typeof SessionControlStateSchema>;

export const QueueStateSourceSchema = z.enum(["unknown", "bestEffort", "authoritative"]);
export type QueueStateSource = z.infer<typeof QueueStateSourceSchema>;

export const SessionCapabilitiesSchema = z.object({
	fileBacked: z.boolean().default(true),
	sdkAttached: z.boolean().default(false),
	rpcAttached: z.boolean().default(false),
	readOnly: z.boolean().default(true),
	promptControl: z.boolean().default(false),
	liveEvents: z.boolean().default(false),
	structured: z.boolean().default(false),
	degraded: z.boolean().default(false),
});
export type SessionCapabilities = z.infer<typeof SessionCapabilitiesSchema>;

export const SessionMetricsSchema = z.object({
	userMessages: z.number().int().nonnegative().default(0),
	assistantMessages: z.number().int().nonnegative().default(0),
	toolExecutions: z.number().int().nonnegative().default(0),
	totalMessages: z.number().int().nonnegative().default(0),
	inputTokens: z.number().int().nonnegative().default(0),
	outputTokens: z.number().int().nonnegative().default(0),
	cacheReadTokens: z.number().int().nonnegative().default(0),
	cacheWriteTokens: z.number().int().nonnegative().default(0),
	totalTokens: z.number().int().nonnegative().default(0),
	estimatedCostUsd: z.number().nonnegative().default(0),
	contextTokens: z.number().int().nonnegative().nullable().default(null),
	contextWindow: z.number().int().positive().nullable().default(null),
	contextPercent: z.number().nonnegative().nullable().default(null),
	contextRemaining: z.number().int().nonnegative().nullable().default(null),
	gitBranch: z.string().optional(),
});
export type SessionMetrics = z.infer<typeof SessionMetricsSchema>;

export const SessionHarnessSchema = z.object({
	id: z.string().min(1),
	label: z.string().min(1),
});
export type SessionHarness = z.infer<typeof SessionHarnessSchema>;

export const DeviceSchema = z.object({
	deviceId: z.string(),
	hostname: z.string(),
	label: z.string().optional(),
	platform: z.string().optional(),
	nodeVersion: z.string().optional(),
	lastSeenAt: z.number().int().nonnegative(),
	connected: z.boolean(),
});
export type DeviceRecord = z.infer<typeof DeviceSchema>;

export const SessionSchema = z.object({
	sessionInstanceId: z.string(),
	agentRuntimeId: z.string(),
	deviceId: z.string(),
	harness: SessionHarnessSchema,
	cwd: z.string(),
	projectName: z.string(),
	sessionId: z.string().default(""),
	sessionFile: z.string().optional(),
	sessionName: z.string().optional(),
	archived: z.boolean().default(false),
	model: z.string().optional(),
	thinkingLevel: z.string().optional(),
	isStreaming: z.boolean(),
	queueSteerCount: z.number().int().nonnegative().default(0),
	queueFollowUpCount: z.number().int().nonnegative().default(0),
	queueStateSource: QueueStateSourceSchema.default("unknown"),
	controlState: SessionControlStateSchema.default("read-only"),
	capabilities: SessionCapabilitiesSchema,
	metrics: SessionMetricsSchema.default({}),
	createdAt: z.number().int().nonnegative().default(0),
	modifiedAt: z.number().int().nonnegative().default(0),
	lastEventAt: z.number().int().nonnegative().default(0),
	status: SessionStatusSchema.default("available"),
	source: z.enum(["filesystem", "sdk", "rpc"]).default("filesystem"),
	lastPreview: z.string().optional(),
	warnings: z.array(z.string()).default([]),
});
export type SessionRecord = z.infer<typeof SessionSchema>;

export const TimelineItemKindSchema = z.enum([
	"user_message",
	"assistant_message",
	"tool_execution",
	"status_note",
	"system_note",
]);
export type TimelineItemKind = z.infer<typeof TimelineItemKindSchema>;

export const TimelineStatusSchema = z.enum(["streaming", "done", "error", "info", "warning"]);
export type TimelineStatus = z.infer<typeof TimelineStatusSchema>;

export const TimelineItemSchema = z.object({
	id: z.string(),
	sessionInstanceId: z.string(),
	ts: z.number().int().nonnegative(),
	kind: TimelineItemKindSchema,
	role: z.enum(["user", "assistant", "tool", "system"]).optional(),
	title: z.string().optional(),
	text: z.string().optional(),
	thinking: z.string().optional(),
	status: TimelineStatusSchema.optional(),
	toolCallId: z.string().optional(),
	toolName: z.string().optional(),
	args: z.unknown().optional(),
	partial: z.boolean().default(false),
	meta: z.record(z.string(), z.unknown()).optional(),
});
export type TimelineItem = z.infer<typeof TimelineItemSchema>;

export const CommandTransportSchema = z.enum(["sdk", "rpc"]);
export type CommandTransport = z.infer<typeof CommandTransportSchema>;

export const CommandStatusSchema = z.enum(["pending", "ack", "failed"]);
export type CommandStatus = z.infer<typeof CommandStatusSchema>;

export const CommandRecordSchema = z.object({
	requestId: z.string(),
	sessionInstanceId: z.string(),
	issuedAt: z.number().int().nonnegative(),
	origin: z.literal("web"),
	mode: PromptModeSchema,
	text: z.string(),
	nativeCommand: NativePiCommandNameSchema.optional(),
	transport: CommandTransportSchema,
	status: CommandStatusSchema,
	error: z.string().optional(),
});
export type CommandRecord = z.infer<typeof CommandRecordSchema>;

export const ModelOptionSchema = z.object({
	provider: z.string(),
	modelId: z.string(),
	label: z.string(),
	contextWindow: z.number().int().positive().optional(),
	reasoning: z.boolean().default(false),
	selected: z.boolean().default(false),
	selectable: z.boolean().optional(),
	settingsRef: z.string().optional(),
	unavailableReason: z.string().optional(),
});
export type ModelOption = z.infer<typeof ModelOptionSchema>;

export const HelperInsertSchema = z.object({
	name: z.string(),
	description: z.string().optional(),
	insertText: z.string(),
});
export type HelperInsert = z.infer<typeof HelperInsertSchema>;

export const NativePiCommandHelperSchema = z.object({
	name: NativePiCommandNameSchema,
	description: z.string(),
	insertText: z.string(),
	argumentHint: z.string().optional(),
	requiresIdle: z.boolean().default(false),
	changesSession: z.boolean().default(false),
});
export type NativePiCommandHelper = z.infer<typeof NativePiCommandHelperSchema>;

export const SessionHelpersSchema = z.object({
	models: z.array(ModelOptionSchema).default([]),
	thinkingLevels: z.array(ThinkingLevelSchema).default([]),
	nativeCommands: z.array(NativePiCommandHelperSchema).default([]),
	slashCommands: z.array(HelperInsertSchema).default([]),
	skills: z.array(HelperInsertSchema).default([]),
	requiresAttach: z.boolean().default(false),
});
export type SessionHelpers = z.infer<typeof SessionHelpersSchema>;

export const SessionDetailSchema = z.object({
	session: SessionSchema,
	timeline: z.array(TimelineItemSchema),
	helpers: SessionHelpersSchema,
});
export type SessionDetail = z.infer<typeof SessionDetailSchema>;

export const ProjectRuntimeSchema = z.object({
	runtimeId: z.string().min(1),
	label: z.string().min(1),
	sessionInstanceId: z.string(),
	sessionName: z.string().optional(),
	controlState: SessionControlStateSchema,
	status: SessionStatusSchema,
	isStreaming: z.boolean().default(false),
	createdAt: z.number().int().nonnegative().default(0),
	lastActivityAt: z.number().int().nonnegative().default(0),
	lastPreview: z.string().optional(),
});
export type ProjectRuntimeSummary = z.infer<typeof ProjectRuntimeSchema>;

export const ProjectSummarySchema = z.object({
	cwd: z.string().min(1),
	projectName: z.string().min(1),
	createdAt: z.number().int().nonnegative().default(0),
	lastActivityAt: z.number().int().nonnegative().default(0),
	runtimes: z.array(ProjectRuntimeSchema).default([]),
});
export type ProjectSummary = z.infer<typeof ProjectSummarySchema>;

export const BootstrapStateSchema = z.object({
	devices: z.array(DeviceSchema),
	projects: z.array(ProjectSummarySchema).default([]),
	sessions: z.array(SessionSchema),
	timelines: z.record(z.string(), z.array(TimelineItemSchema)),
	commands: z.record(z.string(), CommandRecordSchema),
	meta: z.object({
		serverStartedAt: z.number().int().nonnegative(),
		generatedAt: z.number().int().nonnegative(),
		canRestart: z.boolean().optional(),
	}),
});
export type BootstrapState = z.infer<typeof BootstrapStateSchema>;
