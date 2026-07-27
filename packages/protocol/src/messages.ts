import { z } from "zod";
import {
	BootstrapStateSchema,
	CommandRecordSchema,
	CommandTransportSchema,
	DeviceSchema,
	HelperInsertSchema,
	ModelOptionSchema,
	PROTOCOL_VERSION,
	ProjectSummarySchema,
	PromptModeSchema,
	SessionCapabilitiesSchema,
	SessionControlStateSchema,
	SessionDetailSchema,
	SessionHelpersSchema,
	SessionMetricsSchema,
	SessionSchema,
	SessionStatusSchema,
	ThinkingLevelSchema,
	TimelineItemSchema,
} from "./entities.ts";

export const NormalizedSessionEventSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("session.state"),
		ts: z.number().int().nonnegative(),
		data: z.object({
			isStreaming: z.boolean().optional(),
			model: z.string().optional(),
			thinkingLevel: z.string().optional(),
			queueSteerCount: z.number().int().nonnegative().optional(),
			queueFollowUpCount: z.number().int().nonnegative().optional(),
			queueStateSource: z.enum(["unknown", "bestEffort", "authoritative"]).optional(),
			lastPreview: z.string().optional(),
			warnings: z.array(z.string()).optional(),
			controlState: SessionControlStateSchema.optional(),
			status: SessionStatusSchema.optional(),
			modifiedAt: z.number().int().nonnegative().optional(),
			capabilities: SessionCapabilitiesSchema.optional(),
			metrics: SessionMetricsSchema.optional(),
		}),
	}),
	z.object({
		kind: z.literal("message.start"),
		ts: z.number().int().nonnegative(),
		messageId: z.string(),
		role: z.enum(["user", "assistant", "tool"]),
		text: z.string().optional(),
		thinking: z.string().optional(),
		meta: z.record(z.string(), z.unknown()).optional(),
	}),
	z.object({
		kind: z.literal("message.delta"),
		ts: z.number().int().nonnegative(),
		messageId: z.string(),
		delta: z.string(),
		text: z.string().optional(),
		thinking: z.string().optional(),
	}),
	z.object({
		kind: z.literal("message.end"),
		ts: z.number().int().nonnegative(),
		messageId: z.string(),
		text: z.string().optional(),
		thinking: z.string().optional(),
		status: z.enum(["done", "error"]).default("done"),
		meta: z.record(z.string(), z.unknown()).optional(),
	}),
	z.object({
		kind: z.literal("tool.start"),
		ts: z.number().int().nonnegative(),
		toolCallId: z.string(),
		toolName: z.string(),
		args: z.unknown().optional(),
	}),
	z.object({
		kind: z.literal("tool.update"),
		ts: z.number().int().nonnegative(),
		toolCallId: z.string(),
		toolName: z.string(),
		partialText: z.string().optional(),
		partialResult: z.unknown().optional(),
	}),
	z.object({
		kind: z.literal("tool.end"),
		ts: z.number().int().nonnegative(),
		toolCallId: z.string(),
		toolName: z.string(),
		resultText: z.string().optional(),
		result: z.unknown().optional(),
		isError: z.boolean(),
	}),
	z.object({
		kind: z.literal("note"),
		ts: z.number().int().nonnegative(),
		noteType: z.enum(["status", "system"]),
		level: z.enum(["info", "warning", "error"]).default("info"),
		text: z.string(),
	}),
	z.object({
		kind: z.literal("session.shutdown"),
		ts: z.number().int().nonnegative(),
	}),
]);
export type NormalizedSessionEvent = z.infer<typeof NormalizedSessionEventSchema>;

function makeEnvelopeSchema<const T extends string, S extends z.ZodTypeAny>(type: T, payload: S) {
	return z.object({
		v: z.literal(PROTOCOL_VERSION),
		ts: z.number().int().nonnegative(),
		type: z.literal(type),
		payload,
	});
}

export const SessionRemovePayloadSchema = z.object({
	sessionInstanceId: z.string(),
	reason: z.string().optional(),
});
export type SessionRemovePayload = z.infer<typeof SessionRemovePayloadSchema>;

export const SessionSnapshotPayloadSchema = z.object({
	session: SessionSchema,
	timeline: z.array(TimelineItemSchema),
});
export type SessionSnapshotPayload = z.infer<typeof SessionSnapshotPayloadSchema>;

export const SessionEventPayloadSchema = z.object({
	sessionInstanceId: z.string(),
	event: NormalizedSessionEventSchema,
});
export type SessionEventPayload = z.infer<typeof SessionEventPayloadSchema>;

export const CommandResultPayloadSchema = z.object({
	requestId: z.string(),
	sessionInstanceId: z.string().optional(),
	success: z.boolean(),
	transport: CommandTransportSchema.optional(),
	error: z.string().optional(),
	payload: z.unknown().optional(),
});
export type CommandResultPayload = z.infer<typeof CommandResultPayloadSchema>;

export const BrowserWsMessageSchema = z.discriminatedUnion("type", [
	makeEnvelopeSchema("bootstrap", BootstrapStateSchema),
	makeEnvelopeSchema("device.upsert", DeviceSchema),
	makeEnvelopeSchema("session.upsert", SessionSchema),
	makeEnvelopeSchema("session.remove", SessionRemovePayloadSchema),
	makeEnvelopeSchema("session.snapshot", SessionSnapshotPayloadSchema),
	makeEnvelopeSchema("session.event", SessionEventPayloadSchema),
	makeEnvelopeSchema("command.record", CommandRecordSchema),
	makeEnvelopeSchema("command.result", CommandResultPayloadSchema),
]);
export type BrowserWsMessage = z.infer<typeof BrowserWsMessageSchema>;

export const AttachSessionRequestSchema = z.object({
	confirmTakeover: z.boolean().default(true),
});
export type AttachSessionRequest = z.infer<typeof AttachSessionRequestSchema>;

export const PromptRequestSchema = z.object({
	text: z.string().min(1),
	mode: PromptModeSchema.default("normal"),
});
export type PromptRequest = z.infer<typeof PromptRequestSchema>;

export const SetSessionModelRequestSchema = z.object({
	provider: z.string().min(1),
	modelId: z.string().min(1),
});
export type SetSessionModelRequest = z.infer<typeof SetSessionModelRequestSchema>;

export const SetSessionThinkingLevelRequestSchema = z.object({
	level: ThinkingLevelSchema,
});
export type SetSessionThinkingLevelRequest = z.infer<typeof SetSessionThinkingLevelRequestSchema>;

export const ProjectDirectorySchema = z.object({
	name: z.string().min(1),
	path: z.string().min(1),
});
export type ProjectDirectory = z.infer<typeof ProjectDirectorySchema>;

export const ProjectEntryRecentProjectSchema = ProjectSummarySchema;
export type ProjectEntryRecentProject = z.infer<typeof ProjectEntryRecentProjectSchema>;

export const ProjectBrowseQuerySchema = z.object({
	path: z.string().optional(),
});
export type ProjectBrowseQuery = z.infer<typeof ProjectBrowseQuerySchema>;

export const OpenProjectRequestSchema = z.object({
	runtimeId: z.string().min(1),
	cwd: z.string().min(1),
});
export type OpenProjectRequest = z.infer<typeof OpenProjectRequestSchema>;

export const CreateProjectRequestSchema = z.object({
	runtimeId: z.string().min(1),
	parentPath: z.string().min(1),
	projectName: z.string().min(1),
});
export type CreateProjectRequest = z.infer<typeof CreateProjectRequestSchema>;

export const ProjectEntryResponseSchema = z.object({
	workspaceDir: z.string().min(1),
	runtimes: z.array(
		z.object({
			id: z.string().min(1),
			label: z.string().min(1),
		}),
	),
	recentProjects: z.array(ProjectEntryRecentProjectSchema).default([]),
});
export type ProjectEntryResponse = z.infer<typeof ProjectEntryResponseSchema>;

export const ProjectBrowseResponseSchema = z.object({
	workspaceDir: z.string().min(1),
	currentPath: z.string().min(1),
	parentPath: z.string().min(1).optional(),
	directories: z.array(ProjectDirectorySchema).default([]),
});
export type ProjectBrowseResponse = z.infer<typeof ProjectBrowseResponseSchema>;

export const ProjectLaunchResponseSchema = SessionDetailSchema.extend({
	created: z.boolean(),
});
export type ProjectLaunchResponse = z.infer<typeof ProjectLaunchResponseSchema>;

export const SessionHelpersResponseSchema = SessionHelpersSchema;
export type SessionHelpersResponse = z.infer<typeof SessionHelpersResponseSchema>;

export const SessionDetailResponseSchema = SessionDetailSchema;
export type SessionDetailResponse = z.infer<typeof SessionDetailResponseSchema>;

export const SessionHelperInsertSchema = HelperInsertSchema;
export type SessionHelperInsert = z.infer<typeof SessionHelperInsertSchema>;

export const SessionModelOptionSchema = ModelOptionSchema;
export type SessionModelOption = z.infer<typeof SessionModelOptionSchema>;

export function createEnvelope<TType extends string, TPayload>(
	type: TType,
	payload: TPayload,
	ts = Date.now(),
): { v: typeof PROTOCOL_VERSION; type: TType; ts: number; payload: TPayload } {
	return {
		v: PROTOCOL_VERSION,
		type,
		ts,
		payload,
	};
}
