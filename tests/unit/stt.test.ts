import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { SttNodeConfigSchema } from "@pi-lan-hub/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DictationClient } from "../../apps/node/src/stt/dictation-client.ts";
import { SttRuntime } from "../../apps/node/src/stt/runtime.ts";

type Handler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

async function startMockDictation(
	handler: Handler,
): Promise<{ port: number; close: () => Promise<void>; server: Server }> {
	const server = createServer((req, res) => {
		Promise.resolve(handler(req, res)).catch(() => {
			res.statusCode = 500;
			res.end("err");
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	const port = typeof address === "object" && address ? address.port : 0;
	return {
		port,
		server,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}

function mkConfig(port: number, overrides: Partial<{ token: string | null; timeoutMs: number }> = {}) {
	return SttNodeConfigSchema.parse({
		enabled: true,
		provider: "dictation",
		dictation: {
			baseUrl: `http://127.0.0.1:${port}`,
			token: overrides.token ?? null,
			requestTimeoutMs: overrides.timeoutMs ?? 2000,
			healthTtlMs: 50,
		},
	});
}

describe("DictationClient", () => {
	let mock: Awaited<ReturnType<typeof startMockDictation>>;
	afterEach(async () => {
		if (mock) await mock.close();
	});

	it("returns ok on /health", async () => {
		mock = await startMockDictation((req, res) => {
			if (req.url === "/health") {
				res.setHeader("content-type", "application/json");
				res.end(JSON.stringify({ ok: true, service: "dictation" }));
				return;
			}
			res.statusCode = 404;
			res.end();
		});
		const client = new DictationClient(mkConfig(mock.port));
		const h = await client.health();
		expect(h.ok).toBe(true);
		expect(h.service).toBe("dictation");
	});

	it("returns reachable=false when dictation is offline", async () => {
		const client = new DictationClient(mkConfig(1));
		const h = await client.health();
		expect(h.ok).toBe(false);
	});

	it("forwards Authorization header when token configured", async () => {
		let seenAuth = "";
		mock = await startMockDictation((req, res) => {
			seenAuth = req.headers.authorization ?? "";
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify({ ok: true, service: "dictation" }));
		});
		const client = new DictationClient(mkConfig(mock.port, { token: "abc123" }));
		await client.health();
		expect(seenAuth).toBe("Bearer abc123");
	});

	it("maps dictation result to normalized shape", async () => {
		mock = await startMockDictation((req, res) => {
			expect(req.url).toContain("/transcribe?insert=false");
			res.setHeader("content-type", "application/json");
			res.end(
				JSON.stringify({
					ok: true,
					result: {
						raw_text: "hello world",
						corrected_text: "Hello, world.",
						language: "English",
						// fields that must NOT appear in browser-facing response
						audio_path: "/tmp/x.wav",
						context: { focused_app_name: "secret" },
					},
				}),
			);
		});
		const client = new DictationClient(mkConfig(mock.port));
		const out = await client.transcribe(Buffer.from("fake-audio"), "audio/wav");
		expect(out.ok).toBe(true);
		if (out.ok) {
			expect(out.text).toBe("Hello, world.");
			expect(out.rawText).toBe("hello world");
			expect(out.language).toBe("English");
			expect(out.provider).toBe("dictation");
			expect((out as unknown as Record<string, unknown>).audio_path).toBeUndefined();
			expect((out as unknown as Record<string, unknown>).context).toBeUndefined();
		}
	});

	it("maps {ok:false,error} from dictation to normalized error", async () => {
		mock = await startMockDictation((_req, res) => {
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify({ ok: false, error: "asr blew up" }));
		});
		const client = new DictationClient(mkConfig(mock.port));
		const out = await client.transcribe(Buffer.from("x"), "audio/wav");
		expect(out.ok).toBe(false);
		if (!out.ok) expect(out.error).toBe("asr blew up");
	});

	it("treats empty transcript as error", async () => {
		mock = await startMockDictation((_req, res) => {
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify({ ok: true, result: { raw_text: "", corrected_text: "" } }));
		});
		const client = new DictationClient(mkConfig(mock.port));
		const out = await client.transcribe(Buffer.from("x"), "audio/wav");
		expect(out.ok).toBe(false);
	});

	it("times out long requests", async () => {
		mock = await startMockDictation((_req, _res) => {
			// never respond
		});
		const client = new DictationClient(mkConfig(mock.port, { timeoutMs: 100 }));
		const out = await client.transcribe(Buffer.from("x"), "audio/wav");
		expect(out.ok).toBe(false);
		if (!out.ok) expect(out.error).toMatch(/timed out|unreachable/);
	});
});

describe("SttRuntime", () => {
	let mock: Awaited<ReturnType<typeof startMockDictation>>;
	afterEach(async () => {
		if (mock) await mock.close();
	});

	it("snapshot reports reachable when dictation is up", async () => {
		mock = await startMockDictation((_req, res) => {
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify({ ok: true, service: "dictation" }));
		});
		const rt = new SttRuntime(mkConfig(mock.port));
		const snap = await rt.snapshot();
		expect(snap.enabled).toBe(true);
		expect(snap.provider).toBe("dictation");
		expect(snap.reachable).toBe(true);
		expect(snap.acceptedMimes.length).toBeGreaterThan(0);
	});

	it("snapshot reports unreachable when dictation is down", async () => {
		const rt = new SttRuntime(mkConfig(1));
		const snap = await rt.snapshot();
		expect(snap.reachable).toBe(false);
	});

	it("isMimeAccepted accepts audio/* and octet-stream", () => {
		const rt = new SttRuntime(mkConfig(1));
		expect(rt.isMimeAccepted("audio/webm")).toBe(true);
		expect(rt.isMimeAccepted("audio/mp4;codecs=mp4a.40.2")).toBe(true);
		expect(rt.isMimeAccepted("application/octet-stream")).toBe(true);
		expect(rt.isMimeAccepted("text/plain")).toBe(false);
		expect(rt.isMimeAccepted(undefined)).toBe(false);
	});
});
