import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";

export const APP_NAME = "pi-lan-hub";

export const SttNodeConfigSchema = z.object({
	enabled: z.boolean().default(true),
	provider: z.literal("dictation").default("dictation"),
	dictation: z
		.object({
			baseUrl: z.string().url().default("http://127.0.0.1:47832"),
			token: z.string().nullable().default(null),
			requestTimeoutMs: z.number().int().positive().default(120_000),
			healthTtlMs: z.number().int().positive().default(30_000),
			maxBytes: z
				.number()
				.int()
				.positive()
				.default(5 * 1024 * 1024),
			maxDurationSec: z.number().int().positive().default(60),
		})
		.default({}),
});
export type SttNodeConfig = z.infer<typeof SttNodeConfigSchema>;

export const NodeConfigSchema = z.object({
	deviceId: z.string(),
	host: z.string().default("0.0.0.0"),
	port: z.number().int().positive().default(8347),
	label: z.string().optional(),
	allowPrivateOnly: z.boolean().default(true),
	dataDir: z.string(),
	webDistDir: z.string().optional(),
	piAgentDir: z.string().optional(),
	piCommand: z.string().optional(),
	rpcLoadExtensions: z.boolean().optional(),
	pollIntervalMs: z.number().int().positive().default(2000),
	tmuxSocketName: z.string().optional(),
	terminalHistoryLines: z.number().int().positive().default(2000),
	stt: SttNodeConfigSchema.optional(),
});
export type NodeConfig = z.infer<typeof NodeConfigSchema>;

export function defaultDataDir(): string {
	return join(homedir(), "Library", "Application Support", APP_NAME);
}

export function ensureDir(path: string): string {
	mkdirSync(path, { recursive: true });
	return path;
}

export function nodeConfigPath(baseDir = defaultDataDir()): string {
	return join(baseDir, "node.json");
}

export function randomToken(prefix = "plh"): string {
	return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}${crypto.randomUUID().replace(/-/g, "")}`;
}

export function writeJsonFile(path: string, data: unknown): void {
	ensureDir(dirname(path));
	writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function readJsonFile<S extends z.ZodTypeAny>(path: string, schema: S): z.output<S> {
	const raw = readFileSync(path, "utf8");
	return schema.parse(JSON.parse(raw));
}

export function maybeReadJsonFile<S extends z.ZodTypeAny>(path: string, schema: S): z.output<S> | undefined {
	if (!existsSync(path)) return undefined;
	return readJsonFile(path, schema);
}
