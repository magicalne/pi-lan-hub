const CACHE_NAME = "pi-lan-hub-v1";
const STATIC_EXTENSIONS = [".js", ".css", ".png", ".json", ".html", ".woff2", ".woff"];

function isStaticRequest(request) {
	const url = new URL(request.url);
	return STATIC_EXTENSIONS.some((ext) => url.pathname.endsWith(ext)) && !url.pathname.startsWith("/api/");
}

self.addEventListener("install", () => {
	self.skipWaiting();
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((names) => Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))),
	);
	self.clients.claim();
});

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (request.method !== "GET") return;

	// Never cache API calls or WebSocket upgrades.
	const url = new URL(request.url);
	if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) return;

	if (isStaticRequest(request)) {
		// Cache-first for static assets.
		event.respondWith(
			caches.match(request).then((cached) => {
				if (cached) return cached;
				return fetch(request).then((response) => {
					if (response.ok) {
						const clone = response.clone();
						caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
					}
					return response;
				});
			}),
		);
		return;
	}

	// Network-first for navigation / HTML.
	event.respondWith(
		fetch(request)
			.then((response) => {
				if (response.ok) {
					const clone = response.clone();
					caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
				}
				return response;
			})
			.catch(() => caches.match(request)),
	);
});
