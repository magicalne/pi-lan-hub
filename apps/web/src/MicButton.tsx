import type { SttConfig } from "@pi-lan-hub/protocol";
import { useCallback, useRef } from "react";
import { type VoiceRecorderResult, useVoiceRecorder } from "./useVoiceRecorder.ts";

interface MicButtonProps {
	sttConfig?: SttConfig;
	onTranscript: (result: VoiceRecorderResult) => void;
	onError?: (message: string) => void;
	disabled?: boolean;
}

function formatTimer(ms: number): string {
	const totalSec = Math.floor(ms / 1000);
	const m = Math.floor(totalSec / 60);
	const s = totalSec % 60;
	return `${m}:${s.toString().padStart(2, "0")}`;
}

export function MicButton({ sttConfig, onTranscript, onError, disabled }: MicButtonProps) {
	const armedCancelRef = useRef(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const { state, elapsedMs, errorMessage, start, stop, cancel, clearError, uploadBlob, supported } = useVoiceRecorder({
		correct: true,
		maxBytes: sttConfig?.maxBytes,
		maxDurationMs: sttConfig?.maxDurationSec ? sttConfig.maxDurationSec * 1000 : undefined,
		onResult: onTranscript,
		onError,
	});

	const enabled = Boolean(sttConfig?.enabled) && supported && !disabled;

	const handlePointerDown = useCallback(
		(event: React.PointerEvent<HTMLButtonElement>) => {
			if (!enabled) return;
			if (state === "error") clearError();
			event.preventDefault();
			armedCancelRef.current = false;
			(event.target as HTMLButtonElement).setPointerCapture?.(event.pointerId);
			void start();
		},
		[clearError, enabled, start, state],
	);

	const handlePointerMove = useCallback(
		(event: React.PointerEvent<HTMLButtonElement>) => {
			if (state !== "recording") return;
			const target = event.currentTarget;
			const rect = target.getBoundingClientRect();
			const margin = 32;
			const out =
				event.clientX < rect.left - margin ||
				event.clientX > rect.right + margin ||
				event.clientY < rect.top - margin ||
				event.clientY > rect.bottom + margin;
			armedCancelRef.current = out;
		},
		[state],
	);

	const handlePointerUp = useCallback(() => {
		if (state !== "recording") return;
		if (armedCancelRef.current) {
			cancel();
		} else {
			stop();
		}
		armedCancelRef.current = false;
	}, [cancel, state, stop]);

	const handlePointerCancel = useCallback(() => {
		if (state === "recording") cancel();
		armedCancelRef.current = false;
	}, [cancel, state]);

	if (!sttConfig?.enabled) return null;

	const reachable = sttConfig.reachable;

	// Insecure-context fallback: getUserMedia is blocked off-localhost without HTTPS,
	// but <input type="file" accept="audio/*" capture> still works because it goes
	// through the OS recorder / picker, not the WebRTC API.
	const useFileFallback = !supported && reachable;

	const onFilePicked = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = ""; // allow picking the same file twice
		if (!file) return;
		if (state === "error") clearError();
		void uploadBlob(file);
	};

	if (useFileFallback) {
		const pickerBusy = state === "processing";
		return (
			<div className="mic-wrap" data-testid="mic-wrap">
				{pickerBusy ? (
					<div className="mic-status" aria-live="polite">
						<span className="mic-spinner" />
						<span className="mic-hint">Transcribing…</span>
					</div>
				) : state === "error" && errorMessage ? (
					<div className="mic-status error" aria-live="polite" data-testid="mic-error">
						<span className="mic-hint">{errorMessage}</span>
					</div>
				) : (
					<div className="mic-status disabled" aria-live="polite" data-testid="mic-fallback-hint">
						<span className="mic-hint">No HTTPS — upload a recording instead</span>
					</div>
				)}
				<input
					ref={fileInputRef}
					type="file"
					accept="audio/*"
					// `capture` is honored on Android Chrome (opens recorder app); iOS Safari
					// shows the Files / Voice Memos picker. Either way we get an audio blob.
					capture="user"
					style={{ display: "none" }}
					data-testid="stt-file-input"
					onChange={onFilePicked}
				/>
				<button
					type="button"
					className={`mic-button ${pickerBusy ? "is-processing" : ""}`}
					aria-label="Upload audio recording"
					disabled={pickerBusy || disabled}
					data-testid="stt-mic"
					onClick={() => fileInputRef.current?.click()}
					title="Record on phone, then upload (HTTPS not required)"
				>
					{pickerBusy ? "…" : "🎙️"}
				</button>
			</div>
		);
	}

	const disabledReason = !supported
		? typeof window !== "undefined" && window.isSecureContext === false
			? "Voice input needs HTTPS or localhost"
			: "Voice input not supported in this browser"
		: !reachable
			? "Dictation service offline (run `dictation serve`)"
			: null;
	const tooltip =
		disabledReason ??
		(state === "recording"
			? armedCancelRef.current
				? "Release to cancel"
				: "Release to send"
			: "Hold to record voice prompt");

	const ariaLabel =
		state === "recording"
			? "Recording, release to send"
			: state === "processing"
				? "Transcribing"
				: "Hold to record voice prompt";

	const cls = [
		"mic-button",
		state === "recording" ? "is-recording" : "",
		state === "processing" ? "is-processing" : "",
		state === "error" ? "is-error" : "",
		armedCancelRef.current ? "is-armed-cancel" : "",
		!enabled || !reachable ? "is-disabled" : "",
	]
		.filter(Boolean)
		.join(" ");

	return (
		<div className="mic-wrap" data-testid="mic-wrap">
			{state === "recording" ? (
				<div className="mic-status" aria-live="polite">
					<span className="mic-dot" />
					<span className="mic-timer">{formatTimer(elapsedMs)}</span>
					<span className="mic-hint">{armedCancelRef.current ? "release to cancel" : "release to send"}</span>
				</div>
			) : state === "processing" ? (
				<div className="mic-status" aria-live="polite">
					<span className="mic-spinner" />
					<span className="mic-hint">Transcribing…</span>
				</div>
			) : state === "error" && errorMessage ? (
				<div className="mic-status error" aria-live="polite" data-testid="mic-error">
					<span className="mic-hint">{errorMessage}</span>
				</div>
			) : disabledReason ? (
				<div className="mic-status disabled" aria-live="polite" data-testid="mic-disabled-reason">
					<span className="mic-hint">{disabledReason}</span>
				</div>
			) : null}
			<button
				type="button"
				className={cls}
				aria-label={ariaLabel}
				aria-pressed={state === "recording"}
				disabled={!enabled || !reachable}
				data-testid="stt-mic"
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerCancel}
				onPointerLeave={handlePointerUp}
				title={tooltip}
			>
				{state === "recording" ? "⏺" : state === "processing" ? "…" : "🎤"}
			</button>
		</div>
	);
}
