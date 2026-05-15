import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import { AttachSessionRequestSchema, PromptRequestSchema, SetSessionModelRequestSchema } from "@pi-lan-hub/protocol";
import { type NodeConfig, SttNodeConfigSchema, projectBrowserState, selectSessionTabs } from "@pi-lan-hub/shared";
import fastify from "fastify";
import { ForbiddenError, messageForError, statusCodeForError } from "./errors.ts";
import { NodeService, type NodeServiceDependencies } from "./service.ts";
import { SttRuntime } from "./stt/runtime.ts";

function isPrivateIp(ip: string | undefined): boolean {
	if (!ip) return false;
	const normalized = ip.replace(/^::ffff:/, "");
	if (normalized === "127.0.0.1" || normalized === "::1") return true;
	if (normalized.startsWith("10.")) return true;
	if (normalized.startsWith("192.168.")) return true;
	if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(normalized)) return true;
	if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
	return false;
}

export type CreateNodeServerOptions = {
	config: NodeConfig;
	serviceDependencies?: NodeServiceDependencies;
};

export async function createNodeServer({ config, serviceDependencies }: CreateNodeServerOptions) {
	const service = new NodeService(config, serviceDependencies);
	const sttConfig = config.stt ?? SttNodeConfigSchema.parse({});
	const stt = new SttRuntime(sttConfig);
	const app = fastify({ logger: true, routerOptions: { maxParamLength: 4096 }, forceCloseConnections: true });
	await app.register(fastifyWebsocket);

	// Accept raw audio bodies for STT uploads. Cap at the configured maxBytes plus a small margin.
	app.addContentTypeParser(
		/^audio\//,
		{ parseAs: "buffer", bodyLimit: sttConfig.dictation.maxBytes + 1024 },
		(_req, body, done) => done(null, body),
	);
	app.addContentTypeParser(
		"application/octet-stream",
		{ parseAs: "buffer", bodyLimit: sttConfig.dictation.maxBytes + 1024 },
		(_req, body, done) => done(null, body),
	);

	const webRoot = config.webDistDir && existsSync(config.webDistDir) ? config.webDistDir : undefined;
	if (webRoot) {
		await app.register(fastifyStatic, {
			root: webRoot,
			dotfiles: "allow",
		});

		// Service worker must not be cached by the browser.
		app.addHook("onSend", async (request, reply) => {
			if (request.url === "/sw.js") {
				reply.header("Cache-Control", "no-cache");
			}
		});
	}

	function assertBrowserAccess(request: { ip?: string }) {
		if (config.allowPrivateOnly && !isPrivateIp(request.ip)) {
			throw new ForbiddenError("Browser access is restricted to private IP ranges.");
		}
	}

	function sendApiError(
		reply: { status: (code: number) => { send: (body: unknown) => unknown } },
		error: unknown,
		fallbackStatus = 400,
	) {
		return reply.status(statusCodeForError(error, fallbackStatus)).send({ error: messageForError(error) });
	}

	async function runBrowserRoute<T>(
		request: { ip?: string },
		reply: { status: (code: number) => { send: (body: unknown) => unknown } },
		handler: () => Promise<T> | T,
		fallbackStatus = 400,
	) {
		try {
			assertBrowserAccess(request);
			return await handler();
		} catch (error) {
			return sendApiError(reply, error, fallbackStatus);
		}
	}

	app.addHook("onClose", async () => {
		await service.stop();
	});

	app.get("/api/health", async () => ({
		ok: true,
		name: "pi-node",
		version: "0.1.0",
		time: Date.now(),
		sessions: selectSessionTabs(service.state.sessions).length,
		attached: service.state.sessions.filter((session) => session.controlState === "attached").length,
		device: service.state.devices[0] ?? null,
	}));

	app.get("/api/bootstrap", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sttSnapshot = stt.enabled ? await stt.snapshot() : undefined;
				return projectBrowserState(service.state, sttSnapshot ? { stt: sttSnapshot } : undefined);
			},
			403,
		);
	});

	app.get("/api/sessions", async (request, reply) => {
		return runBrowserRoute(request, reply, () => selectSessionTabs(service.state.sessions), 403);
	});

	app.get("/api/sessions/:id", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				return await service.getSessionDetail(sessionId);
			},
			400,
		);
	});

	app.get("/api/sessions/:id/helpers", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				return await service.getSessionHelpers(sessionId);
			},
			400,
		);
	});

	app.post("/api/sessions/:id/attach", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				const body = AttachSessionRequestSchema.parse(request.body ?? {});
				const result = await service.attachSession(sessionId, body.confirmTakeover);
				if (!result.success) {
					return reply.status(409).send(result);
				}
				return result;
			},
			400,
		);
	});

	app.post("/api/sessions/:id/detach", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				return await service.detachSession(sessionId);
			},
			400,
		);
	});

	app.post("/api/sessions/:id/prompt", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				const body = PromptRequestSchema.parse(request.body ?? {});
				const result = await service.issuePrompt(sessionId, body.mode, body.text.trim());
				if (!result.success) {
					return reply.status(409).send(result);
				}
				return result;
			},
			400,
		);
	});

	app.post("/api/sessions/:id/abort", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				const result = await service.abortSession(sessionId);
				if (!result.success) {
					return reply.status(409).send(result);
				}
				return result;
			},
			400,
		);
	});

	app.post("/api/sessions/:id/model", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				const body = SetSessionModelRequestSchema.parse(request.body ?? {});
				const result = await service.setSessionModel(sessionId, body.provider, body.modelId);
				if (!result.success) {
					return reply.status(409).send(result);
				}
				return result;
			},
			400,
		);
	});

	app.get("/api/stt/config", async (request, reply) => {
		return runBrowserRoute(request, reply, async () => await stt.snapshot(), 403);
	});

	app.post("/api/stt/transcribe", async (request, reply) => {
		try {
			assertBrowserAccess(request);
			if (!stt.enabled) {
				return reply.status(503).send({ ok: false, error: "STT disabled in node config" });
			}
			const contentType = (request.headers["content-type"] as string | undefined) ?? "";
			if (!stt.isMimeAccepted(contentType)) {
				return reply.status(415).send({ ok: false, error: `unsupported content-type: ${contentType || "missing"}` });
			}
			const raw = request.body;
			const buffer = Buffer.isBuffer(raw)
				? raw
				: raw instanceof Uint8Array
					? Buffer.from(raw)
					: typeof raw === "string"
						? Buffer.from(raw, "binary")
						: null;
			if (!buffer) {
				return reply.status(400).send({ ok: false, error: "empty audio body" });
			}
			if (buffer.length === 0) {
				return reply.status(400).send({ ok: false, error: "empty audio body" });
			}
			if (buffer.length > stt.maxBytes) {
				return reply
					.status(413)
					.send({ ok: false, error: `audio body too large (${buffer.length} > ${stt.maxBytes})` });
			}
			const correctParam = (request.query as Record<string, string | undefined> | undefined)?.correct;
			const correct = correctParam ? correctParam !== "false" : true;
			const result = await stt.transcribe(buffer, contentType, correct);
			if (!result.ok) {
				return reply.status(502).send(result);
			}
			return result;
		} catch (error) {
			return reply.status(statusCodeForError(error, 400)).send({ ok: false, error: messageForError(error) });
		}
	});

	app.get("/ws/browser", { websocket: true }, async (socket, request) => {
		try {
			assertBrowserAccess(request);
			const sttSnapshot = stt.enabled ? await stt.snapshot() : undefined;
			service.registerBrowser(socket, sttSnapshot ? { stt: sttSnapshot } : undefined);
			socket.on("close", () => service.unregisterBrowser(socket));
		} catch {
			socket.close();
		}
	});

	if (webRoot) {
		app.setNotFoundHandler((request, reply) => {
			if (request.url.startsWith("/api/") || request.url.startsWith("/ws/")) {
				return reply.status(404).send({ error: "Not found" });
			}
			return reply.sendFile("index.html");
		});
	} else {
		app.get("/", async () => ({
			message: "Build apps/web to serve the frontend. API is available under /api.",
		}));
	}

	return {
		app,
		service,
		async start() {
			await service.start();
			try {
				await app.listen({ host: config.host, port: config.port });
				return app;
			} catch (error) {
				await service.stop();
				throw error;
			}
		},
		async stop() {
			// Browsers keep /ws/browser open, which makes app.close() wait forever.
			// Terminate all browser sockets before closing so shutdown actually returns.
			for (const client of service.browserClients) {
				try {
					(client as unknown as { terminate?: () => void }).terminate?.();
				} catch {
					// best effort — fall through to close()
				}
				try {
					client.close();
				} catch {
					// ignored
				}
			}
			service.browserClients.clear();
			await app.close();
		},
	};
}
