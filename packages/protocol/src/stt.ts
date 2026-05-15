import { z } from "zod";

export const SttConfigSchema = z.object({
	enabled: z.boolean(),
	provider: z.string(),
	reachable: z.boolean(),
	lastCheckedAt: z.number().int().nonnegative(),
	maxDurationSec: z.number().int().positive(),
	maxBytes: z.number().int().positive(),
	acceptedMimes: z.array(z.string()),
});
export type SttConfig = z.infer<typeof SttConfigSchema>;

export const SttTranscribeOkSchema = z.object({
	ok: z.literal(true),
	text: z.string(),
	rawText: z.string().optional(),
	language: z.string().optional(),
	durationMs: z.number().int().nonnegative(),
	provider: z.string(),
});
export type SttTranscribeOk = z.infer<typeof SttTranscribeOkSchema>;

export const SttErrorSchema = z.object({
	ok: z.literal(false),
	error: z.string(),
});
export type SttError = z.infer<typeof SttErrorSchema>;

export const SttTranscribeResponseSchema = z.union([SttTranscribeOkSchema, SttErrorSchema]);
export type SttTranscribeResponse = z.infer<typeof SttTranscribeResponseSchema>;
