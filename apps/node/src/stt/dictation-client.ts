import type { SttNodeConfig } from "@pi-lan-hub/shared";

export type DictationHealth = { ok: boolean; service?: string };

export type DictationTranscribeOk = {
	ok: true;
	text: string;
	rawText: string;
	language?: string;
	provider: string;
	durationMs: number;
};

export type DictationTranscribeErr = { ok: false; error: string };

export type DictationTranscribeResult = DictationTranscribeOk | DictationTranscribeErr;

function joinUrl(base: string, path: string): string {
	const trimmed = base.endsWith("/") ? base.slice(0, -1) : base;
	const suffix = path.startsWith("/") ? path : `/${path}`;
	return `${trimmed}${suffix}`;
}

function authHeaders(token: string | null | undefined): Record<string, string> {
	if (!token) return {};
	return { Authorization: `Bearer ${token}` };
}

export class DictationClient {
	constructor(private readonly cfg: SttNodeConfig) {}

	get provider(): string {
		return this.cfg.provider;
	}

	async health(signal?: AbortSignal): Promise<DictationHealth> {
		const url = joinUrl(this.cfg.dictation.baseUrl, "/health");
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 3000);
		const compositeSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
		try {
			const res = await fetch(url, {
				method: "GET",
				headers: authHeaders(this.cfg.dictation.token),
				signal: compositeSignal,
			});
			if (!res.ok) return { ok: false };
			const data = (await res.json()) as DictationHealth;
			return { ok: Boolean(data.ok), service: data.service };
		} catch {
			return { ok: false };
		} finally {
			clearTimeout(timeout);
		}
	}

	async transcribe(
		body: ArrayBuffer | Uint8Array,
		contentType: string,
		options: { correct?: boolean; signal?: AbortSignal } = {},
	): Promise<DictationTranscribeResult> {
		const correct = options.correct ?? true;
		const url = `${joinUrl(this.cfg.dictation.baseUrl, "/transcribe")}?insert=false&correct=${correct ? "true" : "false"}`;
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), this.cfg.dictation.requestTimeoutMs);
		const compositeSignal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
		const startedAt = Date.now();
		try {
			const res = await fetch(url, {
				method: "POST",
				headers: {
					"Content-Type": contentType,
					...authHeaders(this.cfg.dictation.token),
				},
				body: body as BodyInit,
				signal: compositeSignal,
			});
			const durationMs = Date.now() - startedAt;
			if (!res.ok) {
				let detail = res.statusText;
				try {
					const payload = (await res.json()) as { error?: string };
					if (payload?.error) detail = payload.error;
				} catch {
					// ignore body parse errors
				}
				return { ok: false, error: `dictation HTTP ${res.status}: ${detail}` };
			}
			const data = (await res.json()) as {
				ok: boolean;
				error?: string;
				result?: {
					raw_text?: string;
					corrected_text?: string;
					language?: string;
				};
			};
			if (!data.ok) {
				return { ok: false, error: data.error ?? "dictation reported failure" };
			}
			const result = data.result ?? {};
			const text = (result.corrected_text ?? result.raw_text ?? "").trim();
			if (!text) {
				return { ok: false, error: "empty transcript" };
			}
			return {
				ok: true,
				text,
				rawText: (result.raw_text ?? text).trim(),
				language: result.language,
				provider: this.cfg.provider,
				durationMs,
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (message.includes("aborted") || message.includes("AbortError")) {
				return { ok: false, error: "dictation request timed out" };
			}
			return { ok: false, error: `dictation unreachable: ${message}` };
		} finally {
			clearTimeout(timeout);
		}
	}
}
