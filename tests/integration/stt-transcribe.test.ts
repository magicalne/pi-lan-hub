import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeServer } from "../../apps/node/src/server.ts";
import { getFreePort, makeTempDir, removeTempDir } from "../helpers.ts";

type Handler = (req: IncomingMessage, res: ServerResponse, body: Buffer) => void | Promise<void>;

async function startMockDictation(handler: Handler) {
	const server: Server = createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on("data", (c) => chunks.push(c));
		req.on("end", () => {
			Promise.resolve(handler(req, res, Buffer.concat(chunks))).catch(() => {
				if (!res.writableEnded) {
					res.statusCode = 500;
					res.end("err");
				}
			});
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	const port = typeof address === "object" && address ? address.port : 0;
	return {
		port,
		baseUrl: `http://127.0.0.1:${port}`,
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
	while (cleanup.length) {
		const dispose = cleanup.pop();
		if (dispose) await dispose();
	}
});

async function spinNode(dictationBaseUrl: string, dictationToken: string | null = null) {
	const dataDir = await makeTempDir("pi-lan-stt-data-");
	const agentDir = await makeTempDir("pi-lan-stt-agent-");
	cleanup.push(() => removeTempDir(dataDir));
	cleanup.push(() => removeTempDir(agentDir));
	const port = await getFreePort();
	const server = await createNodeServer({
		config: {
			deviceId: "stt-node",
			host: "127.0.0.1",
			port,
			label: "STT Test Node",
			allowPrivateOnly: false,
			dataDir,
			piAgentDir: agentDir,
			rpcLoadExtensions: false,
			pollIntervalMs: 1_000,
			terminalHistoryLines: 50,
			stt: {
				enabled: true,
				provider: "dictation",
				dictation: {
					baseUrl: dictationBaseUrl,
					token: dictationToken,
					requestTimeoutMs: 2_000,
					healthTtlMs: 50,
					maxBytes: 5 * 1024 * 1024,
					maxDurationSec: 60,
				},
			},
		},
	});
	await server.start();
	cleanup.push(() => server.stop());
	return { baseUrl: `http://127.0.0.1:${port}` };
}

describe("STT HTTP integration", () => {
	it("GET /api/stt/config reflects dictation health", async () => {
		const mock = await startMockDictation((req, res) => {
			if (req.url === "/health") {
				res.setHeader("content-type", "application/json");
				res.end(JSON.stringify({ ok: true, service: "dictation" }));
				return;
			}
			res.statusCode = 404;
			res.end();
		});
		cleanup.push(mock.close);
		const node = await spinNode(mock.baseUrl);
		const res = await fetch(`${node.baseUrl}/api/stt/config`);
		expect(res.status).toBe(200);
		const data = (await res.json()) as Record<string, unknown>;
		expect(data.enabled).toBe(true);
		expect(data.provider).toBe("dictation");
		expect(data.reachable).toBe(true);
		expect(Array.isArray(data.acceptedMimes)).toBe(true);
	});

	it("POST /api/stt/transcribe proxies to dictation and projects fields", async () => {
		const seen: { method: string; url: string; auth: string; contentType: string; bodyLen: number } = {
			method: "",
			url: "",
			auth: "",
			contentType: "",
			bodyLen: 0,
		};
		const mock = await startMockDictation((req, res, body) => {
			if (req.url === "/health") {
				res.setHeader("content-type", "application/json");
				res.end(JSON.stringify({ ok: true }));
				return;
			}
			seen.method = req.method ?? "";
			seen.url = req.url ?? "";
			seen.auth = req.headers.authorization ?? "";
			seen.contentType = (req.headers["content-type"] as string) ?? "";
			seen.bodyLen = body.length;
			res.setHeader("content-type", "application/json");
			res.end(
				JSON.stringify({
					ok: true,
					result: {
						raw_text: "hello there",
						corrected_text: "Hello there.",
						language: "English",
						audio_path: "/tmp/x.wav",
						context: { focused_app_name: "secret", clipboard_text: "secret-clip" },
					},
				}),
			);
		});
		cleanup.push(mock.close);
		const node = await spinNode(mock.baseUrl, "tok-xyz");

		const audioBytes = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
		const res = await fetch(`${node.baseUrl}/api/stt/transcribe`, {
			method: "POST",
			headers: { "Content-Type": "audio/webm" },
			body: audioBytes,
		});
		expect(res.status).toBe(200);
		const data = (await res.json()) as Record<string, unknown>;
		expect(data.ok).toBe(true);
		expect(data.text).toBe("Hello there.");
		expect(data.rawText).toBe("hello there");
		expect(data.language).toBe("English");
		expect(data.provider).toBe("dictation");
		// projected — sensitive fields stripped
		expect(data.audio_path).toBeUndefined();
		expect(data.context).toBeUndefined();

		expect(seen.method).toBe("POST");
		expect(seen.url).toContain("/transcribe?insert=false");
		expect(seen.auth).toBe("Bearer tok-xyz");
		expect(seen.contentType).toContain("audio/webm");
		expect(seen.bodyLen).toBe(audioBytes.length);
	});

	it("rejects unsupported content types with 415", async () => {
		const mock = await startMockDictation((_req, res) => {
			res.end(JSON.stringify({ ok: true }));
		});
		cleanup.push(mock.close);
		const node = await spinNode(mock.baseUrl);
		const res = await fetch(`${node.baseUrl}/api/stt/transcribe`, {
			method: "POST",
			headers: { "Content-Type": "text/plain" },
			body: "not audio",
		});
		expect(res.status).toBe(415);
	});

	it("returns 502 when dictation errors", async () => {
		const mock = await startMockDictation((req, res) => {
			if (req.url === "/health") {
				res.setHeader("content-type", "application/json");
				res.end(JSON.stringify({ ok: true }));
				return;
			}
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify({ ok: false, error: "asr failure" }));
		});
		cleanup.push(mock.close);
		const node = await spinNode(mock.baseUrl);
		const res = await fetch(`${node.baseUrl}/api/stt/transcribe`, {
			method: "POST",
			headers: { "Content-Type": "audio/wav" },
			body: Buffer.from([0, 1, 2]),
		});
		expect(res.status).toBe(502);
		const data = (await res.json()) as { ok: boolean; error?: string };
		expect(data.ok).toBe(false);
		expect(data.error).toContain("asr failure");
	});
});
