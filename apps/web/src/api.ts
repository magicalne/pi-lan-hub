export type ServerStatus = "connecting" | "connected" | "reconnecting" | "error";

export type UiActionResult =
	| { ok: true }
	| {
			ok: false;
			error: string;
	  };

function apiUrl(path: string) {
	return path;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
	const headers = new Headers(init?.headers);
	if (init?.body !== undefined && !headers.has("content-type")) {
		headers.set("content-type", "application/json");
	}
	const response = await fetch(apiUrl(path), {
		...init,
		headers,
	});
	if (!response.ok) {
		const error = await response.json().catch(() => ({ error: response.statusText }));
		throw new Error(error.error ?? response.statusText);
	}
	return response.json() as Promise<T>;
}

export function wsUrl(locationLike: Pick<Location, "protocol" | "host"> = window.location) {
	const protocol = locationLike.protocol === "https:" ? "wss:" : "ws:";
	return `${protocol}//${locationLike.host}/ws/browser`;
}

export function actionError(error: unknown): Extract<UiActionResult, { ok: false }> {
	return {
		ok: false,
		error: error instanceof Error ? error.message : String(error),
	};
}

export const okActionResult: UiActionResult = { ok: true };
