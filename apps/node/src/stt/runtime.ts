import type { SttConfig } from "@pi-lan-hub/protocol";
import type { SttNodeConfig } from "@pi-lan-hub/shared";
import { DictationClient } from "./dictation-client.ts";

const ACCEPTED_MIME_PREFIXES = ["audio/", "application/octet-stream"];
const DEFAULT_ACCEPTED_MIMES = [
	"audio/webm",
	"audio/ogg",
	"audio/mp4",
	"audio/mpeg",
	"audio/wav",
	"audio/x-wav",
	"audio/aac",
	"audio/flac",
];

export type SttRuntimeOptions = {
	now?: () => number;
};

export class SttRuntime {
	private readonly client: DictationClient;
	private readonly now: () => number;
	private healthCache: { reachable: boolean; checkedAt: number } = { reachable: false, checkedAt: 0 };
	private inFlightHealth: Promise<boolean> | null = null;

	constructor(
		private readonly cfg: SttNodeConfig,
		options: SttRuntimeOptions = {},
	) {
		this.client = new DictationClient(cfg);
		this.now = options.now ?? (() => Date.now());
	}

	get enabled(): boolean {
		return this.cfg.enabled;
	}

	get maxBytes(): number {
		return this.cfg.dictation.maxBytes;
	}

	isMimeAccepted(contentType: string | undefined): boolean {
		if (!contentType) return false;
		const lower = contentType.toLowerCase().split(";")[0]?.trim() ?? "";
		return ACCEPTED_MIME_PREFIXES.some((prefix) => lower.startsWith(prefix));
	}

	async refreshHealth(force = false): Promise<boolean> {
		if (!this.cfg.enabled) {
			this.healthCache = { reachable: false, checkedAt: this.now() };
			return false;
		}
		const ttl = this.cfg.dictation.healthTtlMs;
		const age = this.now() - this.healthCache.checkedAt;
		if (!force && this.healthCache.checkedAt > 0 && age < ttl) {
			return this.healthCache.reachable;
		}
		if (this.inFlightHealth) return this.inFlightHealth;
		this.inFlightHealth = (async () => {
			const res = await this.client.health();
			this.healthCache = { reachable: res.ok, checkedAt: this.now() };
			return res.ok;
		})();
		try {
			return await this.inFlightHealth;
		} finally {
			this.inFlightHealth = null;
		}
	}

	async snapshot(): Promise<SttConfig> {
		const reachable = await this.refreshHealth(false);
		return {
			enabled: this.cfg.enabled,
			provider: this.cfg.provider,
			reachable,
			lastCheckedAt: this.healthCache.checkedAt,
			maxDurationSec: this.cfg.dictation.maxDurationSec,
			maxBytes: this.cfg.dictation.maxBytes,
			acceptedMimes: DEFAULT_ACCEPTED_MIMES,
		};
	}

	async transcribe(body: Buffer, contentType: string, correct: boolean) {
		const result = await this.client.transcribe(body, contentType, { correct });
		if (!result.ok) {
			// On failure, force a health re-check next time to avoid stale "reachable: true".
			this.healthCache = { reachable: false, checkedAt: 0 };
		}
		return result;
	}
}
