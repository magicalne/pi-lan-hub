import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceRecorderState = "idle" | "requesting" | "recording" | "processing" | "error" | "unavailable";

export interface VoiceRecorderResult {
	text: string;
	rawText?: string;
	language?: string;
	durationMs: number;
	provider: string;
}

export interface UseVoiceRecorderOptions {
	endpoint?: string;
	correct?: boolean;
	maxDurationMs?: number;
	minDurationMs?: number;
	maxBytes?: number;
	onResult: (result: VoiceRecorderResult) => void;
	onError?: (message: string) => void;
}

const PREFERRED_MIMES = [
	"audio/webm;codecs=opus",
	"audio/webm",
	"audio/mp4;codecs=mp4a.40.2",
	"audio/mp4",
	"audio/ogg;codecs=opus",
];

function pickMime(): string | undefined {
	const MR: typeof MediaRecorder | undefined =
		typeof window === "undefined" ? undefined : (window.MediaRecorder as typeof MediaRecorder | undefined);
	if (!MR || typeof MR.isTypeSupported !== "function") return undefined;
	for (const mime of PREFERRED_MIMES) {
		try {
			if (MR.isTypeSupported(mime)) return mime;
		} catch {
			// ignore
		}
	}
	return undefined;
}

export function isVoiceRecorderSupported(): boolean {
	if (typeof window === "undefined") return false;
	const hasMR = typeof window.MediaRecorder === "function";
	const hasGUM = Boolean(navigator.mediaDevices?.getUserMedia);
	return hasMR && hasGUM;
}

export function useVoiceRecorder(options: UseVoiceRecorderOptions) {
	const {
		endpoint = "/api/stt/transcribe",
		correct = true,
		maxDurationMs = 60_000,
		minDurationMs = 300,
		maxBytes = 5 * 1024 * 1024,
		onResult,
		onError,
	} = options;

	const [state, setState] = useState<VoiceRecorderState>(() => (isVoiceRecorderSupported() ? "idle" : "unavailable"));
	const [elapsedMs, setElapsedMs] = useState(0);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	const recorderRef = useRef<MediaRecorder | null>(null);
	const streamRef = useRef<MediaStream | null>(null);
	const chunksRef = useRef<Blob[]>([]);
	const startedAtRef = useRef<number>(0);
	const cancelledRef = useRef(false);
	const timerRef = useRef<number | null>(null);
	const stopTimeoutRef = useRef<number | null>(null);
	const mimeRef = useRef<string | undefined>(undefined);

	const cleanupStream = useCallback(() => {
		if (timerRef.current !== null) {
			window.clearInterval(timerRef.current);
			timerRef.current = null;
		}
		if (stopTimeoutRef.current !== null) {
			window.clearTimeout(stopTimeoutRef.current);
			stopTimeoutRef.current = null;
		}
		if (streamRef.current) {
			for (const track of streamRef.current.getTracks()) {
				try {
					track.stop();
				} catch {
					// ignore
				}
			}
			streamRef.current = null;
		}
		recorderRef.current = null;
	}, []);

	const fail = useCallback(
		(message: string) => {
			setErrorMessage(message);
			setState("error");
			cleanupStream();
			onError?.(message);
		},
		[cleanupStream, onError],
	);

	const upload = useCallback(
		async (blob: Blob) => {
			setState("processing");
			try {
				const res = await fetch(`${endpoint}?correct=${correct ? "true" : "false"}`, {
					method: "POST",
					headers: { "Content-Type": blob.type || "application/octet-stream" },
					body: blob,
				});
				const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as
					| { ok: true; text: string; rawText?: string; language?: string; durationMs: number; provider: string }
					| { ok: false; error: string };
				if (!res.ok || !data.ok) {
					const message = "error" in data && data.error ? data.error : `HTTP ${res.status}`;
					fail(message);
					return;
				}
				onResult({
					text: data.text,
					rawText: data.rawText,
					language: data.language,
					durationMs: data.durationMs,
					provider: data.provider,
				});
				setErrorMessage(null);
				setState("idle");
			} catch (error) {
				fail(error instanceof Error ? error.message : String(error));
			}
		},
		[correct, endpoint, fail, onResult],
	);

	const uploadBlob = useCallback(
		async (blob: Blob) => {
			if (state === "recording" || state === "processing" || state === "requesting") return;
			if (blob.size === 0) {
				fail("Empty recording");
				return;
			}
			if (blob.size > maxBytes) {
				fail(`Recording too large (${blob.size} > ${maxBytes})`);
				return;
			}
			setErrorMessage(null);
			await upload(blob);
		},
		[fail, maxBytes, state, upload],
	);

	const start = useCallback(async () => {
		if (!isVoiceRecorderSupported()) {
			setState("unavailable");
			return;
		}
		if (state === "recording" || state === "processing" || state === "requesting") return;
		setErrorMessage(null);
		setState("requesting");
		cancelledRef.current = false;
		chunksRef.current = [];

		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (error) {
			const name = error instanceof Error ? error.name : "";
			const message =
				name === "NotAllowedError"
					? "Microphone permission denied"
					: name === "NotFoundError"
						? "No microphone detected"
						: error instanceof Error
							? error.message
							: String(error);
			fail(message);
			return;
		}
		streamRef.current = stream;
		const mime = pickMime();
		mimeRef.current = mime;
		let recorder: MediaRecorder;
		try {
			recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
		} catch (error) {
			fail(error instanceof Error ? error.message : String(error));
			return;
		}
		recorderRef.current = recorder;
		recorder.addEventListener("dataavailable", (event) => {
			if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
		});
		recorder.addEventListener("stop", () => {
			const wasCancelled = cancelledRef.current;
			const recordedFor = Date.now() - startedAtRef.current;
			cleanupStream();
			if (wasCancelled) {
				setState("idle");
				return;
			}
			if (recordedFor < minDurationMs) {
				setErrorMessage("Hold to record");
				setState("error");
				return;
			}
			const blobType = mimeRef.current ?? chunksRef.current[0]?.type ?? "audio/webm";
			const blob = new Blob(chunksRef.current, { type: blobType });
			if (blob.size === 0) {
				fail("Empty recording");
				return;
			}
			if (blob.size > maxBytes) {
				fail("Recording too large");
				return;
			}
			void upload(blob);
		});

		startedAtRef.current = Date.now();
		setElapsedMs(0);
		recorder.start(250);
		setState("recording");
		timerRef.current = window.setInterval(() => {
			setElapsedMs(Date.now() - startedAtRef.current);
		}, 100);
		stopTimeoutRef.current = window.setTimeout(() => {
			// Force stop at max duration.
			if (recorderRef.current && recorderRef.current.state !== "inactive") {
				try {
					recorderRef.current.stop();
				} catch {
					// ignore
				}
			}
		}, maxDurationMs);
	}, [cleanupStream, fail, maxBytes, maxDurationMs, minDurationMs, state, upload]);

	const stop = useCallback(() => {
		const recorder = recorderRef.current;
		if (!recorder || recorder.state === "inactive") return;
		cancelledRef.current = false;
		try {
			recorder.stop();
		} catch {
			cleanupStream();
			setState("idle");
		}
	}, [cleanupStream]);

	const cancel = useCallback(() => {
		const recorder = recorderRef.current;
		cancelledRef.current = true;
		if (recorder && recorder.state !== "inactive") {
			try {
				recorder.stop();
			} catch {
				cleanupStream();
				setState("idle");
			}
		} else {
			cleanupStream();
			setState("idle");
		}
	}, [cleanupStream]);

	const clearError = useCallback(() => {
		if (state === "error") setState("idle");
		setErrorMessage(null);
	}, [state]);

	useEffect(() => {
		return () => {
			cleanupStream();
		};
	}, [cleanupStream]);

	return {
		state,
		elapsedMs,
		errorMessage,
		start,
		stop,
		cancel,
		clearError,
		uploadBlob,
		supported: state !== "unavailable",
	};
}
