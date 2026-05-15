import type { PromptMode, SessionHelpers, SessionRecord, SttConfig } from "@pi-lan-hub/protocol";
import { sessionPrimaryStatus } from "@pi-lan-hub/shared/browser";
import { useCallback, useRef, useState } from "react";
import { MicButton } from "../MicButton.tsx";
import type { UiActionResult } from "../api.ts";
import { compactNumber, defaultMode, modeDescription, statusClass } from "../format.ts";
import type { VoiceRecorderResult } from "../useVoiceRecorder.ts";

type HelperPanel = "commands" | "skills" | "model" | null;

interface PromptSheetProps {
	session: SessionRecord;
	helpers: SessionHelpers;
	onClose: () => void;
	onSend: (text: string, mode: PromptMode) => Promise<UiActionResult>;
	onStop: () => Promise<UiActionResult>;
	onDetach: () => Promise<UiActionResult>;
	onModelChange: (provider: string, modelId: string) => Promise<UiActionResult>;
	isStopping: boolean;
	isDetaching: boolean;
	isSwitchingModel: boolean;
	isSending: boolean;
	sttConfig?: SttConfig;
}

export function PromptSheet({
	session,
	helpers,
	onClose,
	onSend,
	onStop,
	onDetach,
	onModelChange,
	isStopping,
	isDetaching,
	isSwitchingModel,
	isSending,
	sttConfig,
}: PromptSheetProps) {
	const [draft, setDraft] = useState("");
	const [mode, setMode] = useState<PromptMode>(defaultMode(session));
	const [helperPanel, setHelperPanel] = useState<HelperPanel>(null);
	const [localError, setLocalError] = useState<string>();
	const [sttNotice, setSttNotice] = useState<string | null>(null);
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);

	const handleTranscript = useCallback((result: VoiceRecorderResult) => {
		const el = textareaRef.current;
		const insertText = result.text;
		setDraft((current) => {
			if (!el) {
				return current ? `${current.trimEnd()} ${insertText}` : insertText;
			}
			const start = el.selectionStart ?? current.length;
			const end = el.selectionEnd ?? current.length;
			const before = current.slice(0, start);
			const after = current.slice(end);
			const sep = before && !/\s$/.test(before) ? " " : "";
			const next = `${before}${sep}${insertText}${after}`;
			requestAnimationFrame(() => {
				if (!el) return;
				const caret = (before + sep + insertText).length;
				el.focus();
				el.setSelectionRange(caret, caret);
			});
			return next;
		});
		setSttNotice(`🎤 transcribed in ${(result.durationMs / 1000).toFixed(1)}s`);
		window.setTimeout(() => setSttNotice(null), 2200);
	}, []);

	const selectedHelperModel = helpers.models.find((helperModel) => helperModel.selected);
	const selectedModelValue = session.model
		? session.model
		: selectedHelperModel
			? `${selectedHelperModel.provider}/${selectedHelperModel.modelId}`
			: "";
	const selectedModelLabel = helpers.models.find(
		(helperModel) => `${helperModel.provider}/${helperModel.modelId}` === selectedModelValue,
	)?.label;
	const primaryStatus = sessionPrimaryStatus(session);

	function appendHelper(insertText: string) {
		setDraft((current) => (current.trim() ? `${current.trimEnd()} ${insertText}` : insertText));
		setHelperPanel(null);
	}

	async function handleSend() {
		if (!draft.trim()) return;
		setLocalError(undefined);
		const result = await onSend(draft, mode);
		if (!result.ok) {
			setLocalError(result.error);
			return;
		}
		setDraft("");
		setHelperPanel(null);
	}

	async function handleStop() {
		setLocalError(undefined);
		const result = await onStop();
		if (!result.ok) {
			setLocalError(result.error);
		}
	}

	async function handleDetach() {
		setLocalError(undefined);
		const result = await onDetach();
		if (!result.ok) {
			setLocalError(result.error);
		}
	}

	async function handleModelChange(value: string) {
		setLocalError(undefined);
		const [provider, ...modelParts] = value.split("/");
		const modelId = modelParts.join("/");
		if (!provider || !modelId) return;
		const result = await onModelChange(provider, modelId);
		if (!result.ok) {
			setLocalError(result.error);
			return;
		}
		setHelperPanel(null);
	}

	return (
		<div className="sheet-layer" data-testid="prompt-sheet">
			<button type="button" className="sheet-backdrop" onClick={onClose} aria-label="Close prompt sheet" />
			<section className="prompt-sheet" aria-label="Prompt composer">
				<div className="sheet-handle" aria-hidden="true" />
				<div className="sheet-head">
					<div>
						<div className="sheet-kicker">{session.controlState === "attached" ? "Attached" : "Read-only"}</div>
						<h2>{session.isStreaming ? "Steer agent" : "New prompt"}</h2>
					</div>
					<div className="sheet-head-actions">
						<button
							type="button"
							className="helper-chip"
							onClick={() => void handleDetach()}
							disabled={isDetaching}
							data-testid="detach-session"
						>
							{isDetaching ? "Detaching…" : "Detach"}
						</button>
						<button type="button" className="icon-button" onClick={onClose} aria-label="Close prompt sheet">
							×
						</button>
					</div>
				</div>

				<div className="safety-card">
					<span className={`status-pill ${statusClass(primaryStatus)}`}>{primaryStatus}</span>
					<span>
						Prompts are sent through pi RPC mode, matching the terminal agent control path. Stop or steer a busy loop
						before taking over.
					</span>
				</div>

				<div className="mode-row" role="tablist" aria-label="Prompt mode">
					<button
						type="button"
						className={mode === "normal" ? "mode active" : "mode"}
						onClick={() => setMode("normal")}
					>
						Normal
					</button>
					<button type="button" className={mode === "steer" ? "mode active" : "mode"} onClick={() => setMode("steer")}>
						Steer
					</button>
					<button
						type="button"
						className={mode === "followUp" ? "mode active" : "mode"}
						onClick={() => setMode("followUp")}
					>
						Follow-up
					</button>
				</div>
				<div className="mode-description">{modeDescription(mode)}</div>

				<textarea
					ref={textareaRef}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					placeholder="Ask pi to inspect, refactor, verify, or continue..."
					data-testid="composer-input"
				/>

				{sttNotice ? (
					<div className="stt-notice" data-testid="stt-notice">
						{sttNotice}
					</div>
				) : null}

				<div className="composer-voice-row">
					<MicButton
						sttConfig={sttConfig}
						onTranscript={handleTranscript}
						onError={(message) => setLocalError(message)}
					/>
				</div>

				<div className="sheet-tools">
					<button
						type="button"
						className="helper-chip"
						onClick={() => setHelperPanel(helperPanel === "commands" ? null : "commands")}
						data-testid="commands-trigger"
					>
						/ Commands
					</button>
					<button
						type="button"
						className="helper-chip"
						onClick={() => setHelperPanel(helperPanel === "skills" ? null : "skills")}
						data-testid="skills-trigger"
					>
						Skills
					</button>
					<button
						type="button"
						className="helper-chip"
						onClick={() => setHelperPanel(helperPanel === "model" ? null : "model")}
						data-testid="model-trigger"
					>
						{selectedModelLabel ?? session.model ?? "Model"}
					</button>
					{session.isStreaming ? (
						<button
							type="button"
							className="helper-chip danger"
							onClick={() => void handleStop()}
							disabled={isStopping}
							data-testid="sheet-stop"
						>
							{isStopping ? "Stopping…" : "Stop"}
						</button>
					) : null}
				</div>

				{helperPanel === "commands" ? (
					<div className="helper-panel" data-testid="slash-helper-list">
						{helpers.nativeCommands.length > 0 ? (
							<div className="helper-section">
								<div className="helper-panel-title">Pi native commands</div>
								{helpers.nativeCommands.map((helper) => (
									<button
										type="button"
										key={`native:${helper.name}`}
										className="helper-option native-command-option"
										onClick={() => appendHelper(helper.insertText)}
										data-testid={`native-command-${helper.name}`}
									>
										<span>/{helper.name}</span>
										<small>
											{helper.argumentHint ? `${helper.argumentHint} — ` : ""}
											{helper.description}
										</small>
									</button>
								))}
							</div>
						) : null}
						<div className="helper-section">
							<div className="helper-panel-title">Prompt templates & extensions</div>
							{helpers.slashCommands.length === 0 ? (
								<span className="helper-empty">No prompt or extension commands discovered.</span>
							) : null}
							{helpers.slashCommands.map((helper) => (
								<button
									type="button"
									key={helper.name}
									className="helper-option"
									onClick={() => appendHelper(helper.insertText)}
								>
									<span>/{helper.name}</span>
									<small>{helper.description ?? "Insert command"}</small>
								</button>
							))}
						</div>
					</div>
				) : null}

				{helperPanel === "skills" ? (
					<div className="helper-panel" data-testid="skill-helper-list">
						<div className="helper-panel-title">Skills</div>
						{helpers.skills.length === 0 ? <span className="helper-empty">No skills discovered.</span> : null}
						{helpers.skills.map((helper) => (
							<button
								type="button"
								key={helper.name}
								className="helper-option"
								onClick={() => appendHelper(helper.insertText)}
							>
								<span>{helper.name}</span>
								<small>{helper.description ?? "Insert skill"}</small>
							</button>
						))}
					</div>
				) : null}

				{helperPanel === "model" ? (
					<div className="helper-panel" data-testid="model-helper-list">
						<div className="helper-panel-title">Model</div>
						{helpers.models.length === 0 ? <span className="helper-empty">No models discovered.</span> : null}
						{helpers.models.map((helperModel) => {
							const value = `${helperModel.provider}/${helperModel.modelId}`;
							const isUnavailable = helperModel.selectable === false;
							return (
								<button
									type="button"
									key={`${value}:${helperModel.settingsRef ?? ""}`}
									className={isUnavailable ? "helper-option unavailable" : "helper-option"}
									onClick={() => {
										if (!isUnavailable) void handleModelChange(value);
									}}
									disabled={isUnavailable || isSwitchingModel || session.isStreaming}
									title={helperModel.unavailableReason}
								>
									<span>{helperModel.label}</span>
									<small>
										{helperModel.unavailableReason ??
											(value === selectedModelValue
												? "Selected"
												: `${compactNumber(helperModel.contextWindow)} context`)}
									</small>
								</button>
							);
						})}
					</div>
				) : null}

				<div className="sheet-actions">
					<button
						type="button"
						className="primary-button send-button"
						onClick={() => void handleSend()}
						disabled={!draft.trim() || isSending}
						data-testid="composer-send"
					>
						{isSending ? "Sending…" : "Send ↑"}
					</button>
				</div>
				{localError ? (
					<div className="error-banner" data-testid="prompt-sheet-error">
						{localError}
					</div>
				) : null}
			</section>
		</div>
	);
}
