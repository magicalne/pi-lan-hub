import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import {
	AttachSessionRequestSchema,
	CreateProjectRequestSchema,
	OpenProjectRequestSchema,
	ProjectBrowseQuerySchema,
	PromptRequestSchema,
	SetSessionModelRequestSchema,
	SetSessionThinkingLevelRequestSchema,
} from "@pi-lan-hub/protocol";
import { type NodeConfig, projectBrowserState, selectProjectSummaries } from "@pi-lan-hub/shared";
import fastify from "fastify";
import { ForbiddenError, messageForError, statusCodeForError } from "./errors.ts";
import type { NodeServerLifecycle } from "./restart-controller.ts";
import { NodeService, type NodeServiceDependencies } from "./service.ts";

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
	lifecycle?: NodeServerLifecycle;
};

export async function createNodeServer({ config, serviceDependencies, lifecycle }: CreateNodeServerOptions) {
	const service = new NodeService(config, serviceDependencies);
	if (lifecycle?.canRestart) {
		service.state = {
			...service.state,
			meta: {
				...service.state.meta,
				canRestart: true,
			},
		};
	}
	const app = fastify({ logger: true, routerOptions: { maxParamLength: 4096 }, forceCloseConnections: true });
	await app.register(fastifyWebsocket);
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
		name: "pi-lan-hub-node",
		version: "0.1.0",
		time: Date.now(),
		sessions: selectProjectSummaries(service.state.sessions).length,
		attached: service.state.sessions.filter((session) => session.controlState === "attached").length,
		device: service.state.devices[0] ?? null,
		canRestart: Boolean(lifecycle?.canRestart),
	}));

	app.get("/api/bootstrap", async (request, reply) => {
		return runBrowserRoute(request, reply, async () => projectBrowserState(service.state), 403);
	});

	app.get("/api/projects/entry", async (request, reply) => {
		return runBrowserRoute(request, reply, async () => await service.getProjectEntry(), 403);
	});

	app.get("/api/projects/browse", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const query = ProjectBrowseQuerySchema.parse(request.query ?? {});
				return await service.browseProjects(query.path);
			},
			400,
		);
	});

	app.post("/api/projects/open", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const body = OpenProjectRequestSchema.parse(request.body ?? {});
				return await service.openProject(body.runtimeId, body.cwd);
			},
			400,
		);
	});

	app.post("/api/projects/create", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const body = CreateProjectRequestSchema.parse(request.body ?? {});
				return await service.createProject(body.runtimeId, body.parentPath, body.projectName);
			},
			400,
		);
	});

	app.get("/api/sessions", async (request, reply) => {
		return runBrowserRoute(request, reply, () => selectProjectSummaries(service.state.sessions), 403);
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

	app.post("/api/sessions/:id/thinking", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const sessionId = (request.params as { id: string }).id;
				const body = SetSessionThinkingLevelRequestSchema.parse(request.body ?? {});
				const result = await service.setSessionThinkingLevel(sessionId, body.level);
				if (!result.success) {
					return reply.status(409).send(result);
				}
				return result;
			},
			400,
		);
	});

	app.post("/api/node/restart", async (request, reply) => {
		return runBrowserRoute(
			request,
			reply,
			async () => {
				const body = (request.body ?? {}) as { confirmRestart?: boolean };
				if (body.confirmRestart !== true) {
					return reply.status(409).send({ ok: false, error: "Restart requires explicit confirmation." });
				}
				if (!lifecycle?.canRestart) {
					return reply.status(503).send({ ok: false, error: "Remote restart is unavailable for this node process." });
				}
				reply.raw.once("finish", () => {
					void lifecycle.requestRestart().catch((error) => {
						app.log.error({ err: error }, "Failed to restart node process");
					});
				});
				return reply.status(202).send({ ok: true, restarting: true });
			},
			400,
		);
	});

	app.get("/ws/browser", { websocket: true }, async (socket, request) => {
		try {
			assertBrowserAccess(request);
			service.registerBrowser(socket);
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
