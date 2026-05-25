import type { PromptMode, SessionHelpers, SessionRecord, ThinkingLevel } from "@pi-lan-hub/protocol";
import { formatThinkingLevelLabel, sessionPrimaryStatus } from "@pi-lan-hub/shared/browser";
import { useCallback, useMemo, useRef, useState } from "react";
import type { UiActionResult } from "../api.ts";
import { defaultMode, modeDescription, statusClass } from "../format.ts";
import { HelperSelectionDialog } from "./HelperSelectionDialog.tsx";
import { ModelSelectorDialog } from "./ModelSelectorDialog.tsx";
import { ThinkingSelectorDialog } from "./ThinkingSelectorDialog.tsx";

type HelperDialog = "commands" | "skills" | null;

interface PromptSheetProps {
	session: SessionRecord;
	helpers: SessionHelpers;
	onClose: () => void;
	onSend: (text: string, mode: PromptMode) => Promise<UiActionResult>;
	onStop: () => Promise<UiActionResult>;
	onDetach: () => Promise<UiActionResult>;
	onModelChange: (provider: string, modelId: string) => Promise<UiActionResult>;
	onThinkingLevelChange: (level: ThinkingLevel) => Promise<UiActionResult>;
	isStopping: boolean;
	isDetaching: boolean;
	isSwitchingModel: boolean;
	isSwitchingThinking: boolean;
	isSending: boolean;
}

export function PromptSheet({
	session,
	helpers,
	onClose,
	onSend,
	onStop,
	onDetach,
	onModelChange,
	onThinkingLevelChange,
	isStopping,
	isDetaching,
	isSwitchingModel,
	isSwitchingThinking,
	isSending,
}: PromptSheetProps) {
	const [draft, setDraft] = useState("");
	const [mode, setMode] = useState<PromptMode>(defaultMode(session));
	const [helperDialog, setHelperDialog] = useState<HelperDialog>(null);
	const [modelSelectorOpen, setModelSelectorOpen] = useState(false);
	const [thinkingSelectorOpen, setThinkingSelectorOpen] = useState(false);
	const [localError, setLocalError] = useState<string>();
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	const selectedHelperModel = helpers.models.find((helperModel) => helperModel.selected);
	const selectedModelValue = session.model
		? session.model
		: selectedHelperModel
			? `${selectedHelperModel.provider}/${selectedHelperModel.modelId}`
			: "";
	const selectedModelLabel = helpers.models.find(
		(helperModel) => `${helperModel.provider}/${helperModel.modelId}` === selectedModelValue,
	)?.label;
	const selectedThinkingLabel = formatThinkingLevelLabel(session.thinkingLevel ?? helpers.thinkingLevels[0]);
	const primaryStatus = sessionPrimaryStatus(session);

	const commandSections = useMemo(
		() => [
			{
				title: "Agent native commands",
				emptyMessage: "No native agent commands are available right now.",
				items: helpers.nativeCommands.map((helper) => ({
					key: `native:${helper.name}`,
					title: `/${helper.name}`,
					insertText: helper.insertText,
					description: `${helper.argumentHint ? `${helper.argumentHint} — ` : ""}${helper.description}`,
					kindLabel: "native",
					accent: "native" as const,
					dataTestId: `native-command-${helper.name}`,
				})),
			},
			{
				title: "Prompt templates & extensions",
				emptyMessage: "No prompt or extension commands discovered.",
				items: helpers.slashCommands.map((helper) => ({
					key: `slash:${helper.name}`,
					title: `/${helper.name}`,
					insertText: helper.insertText,
					description: helper.description ?? "Insert command",
					kindLabel: "slash",
					dataTestId: `slash-command-${helper.name}`,
				})),
			},
		],
		[helpers.nativeCommands, helpers.slashCommands],
	);

	const skillSections = useMemo(
		() => [
			{
				title: "Skills",
				emptyMessage: "No skills discovered.",
				items: helpers.skills.map((helper) => ({
					key: `skill:${helper.name}`,
					title: helper.name,
					insertText: helper.insertText,
					description: helper.description ?? "Insert skill",
					kindLabel: "skill",
					dataTestId: `skill-helper-${helper.name}`,
				})),
			},
		],
		[helpers.skills],
	);

	function appendHelper(insertText: string) {
		setDraft((current) => (current.trim() ? `${current.trimEnd()} ${insertText}` : insertText));
		setHelperDialog(null);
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
		setHelperDialog(null);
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

	async function handleModelSelect(provider: string, modelId: string) {
		setLocalError(undefined);
		const result = await onModelChange(provider, modelId);
		if (!result.ok) {
			setLocalError(result.error);
			return;
		}
		setModelSelectorOpen(false);
	}

	async function handleThinkingLevelSelect(level: ThinkingLevel) {
		setLocalError(undefined);
		const result = await onThinkingLevelChange(level);
		if (!result.ok) {
			setLocalError(result.error);
			return;
		}
		setThinkingSelectorOpen(false);
	}

	return (
		<div className="sheet-layer" data-testid="prompt-sheet">
			<button type="button" className="sheet-backdrop" onClick={onClose} aria-label="Close prompt sheet" />
			<section className="prompt-sheet" aria-label="Prompt composer">
				<div className="sheet-handle" aria-hidden="true" />
				<div className="sheet-head">
					<div>
						<div className="sheet-kicker">
							{session.harness.label} · {session.controlState === "attached" ? "Attached" : "Read-only"}
						</div>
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
						Prompts are sent through {session.harness.label} RPC mode, matching the terminal control path. Stop or steer
						a busy loop before taking over.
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
					placeholder="Ask agent to inspect, refactor, verify, or continue..."
					data-testid="composer-input"
				/>

				<div className="sheet-tools">
					<button
						type="button"
						className="helper-chip helper-chip-model"
						onClick={() => setHelperDialog("commands")}
						data-testid="commands-trigger"
					>
						/ Commands
					</button>
					<button
						type="button"
						className="helper-chip helper-chip-model"
						onClick={() => setHelperDialog("skills")}
						data-testid="skills-trigger"
					>
						Skills
					</button>
					<button
						type="button"
						className="helper-chip helper-chip-model"
						onClick={() => setModelSelectorOpen(true)}
						data-testid="model-trigger"
					>
						{selectedModelLabel ?? session.model ?? "Model"}
					</button>
					<button
						type="button"
						className="helper-chip helper-chip-model"
						onClick={() => setThinkingSelectorOpen(true)}
						data-testid="thinking-trigger"
						disabled={helpers.thinkingLevels.length === 0}
					>
						{selectedThinkingLabel}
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
			{helperDialog === "commands" ? (
				<HelperSelectionDialog
					dataTestId="commands-selector-dialog"
					ariaLabel="Choose command helper"
					closeLabel="Close commands selector"
					kicker="Command helpers"
					title="Slash commands"
					description="Browse native agent commands, prompt templates, and extension commands with the same full-screen picker style as model selection."
					leadTitle="Command insertion"
					leadDescription="Selecting a helper inserts its slash command into the composer draft instead of sending it immediately."
					searchPlaceholder="Search native commands, slash commands, or extensions..."
					sections={commandSections}
					onClose={() => setHelperDialog(null)}
					onSelect={appendHelper}
				/>
			) : null}
			{helperDialog === "skills" ? (
				<HelperSelectionDialog
					dataTestId="skills-selector-dialog"
					ariaLabel="Choose skill helper"
					closeLabel="Close skills selector"
					kicker="Skill helpers"
					title="Skills"
					description="Browse installed skills in the same mobile-friendly full-screen picker used for models and thinking levels."
					leadTitle="Skill insertion"
					leadDescription="Selecting a skill inserts its /skill command into the draft so you can adjust or send it when ready."
					searchPlaceholder="Search skills by name or description..."
					sections={skillSections}
					onClose={() => setHelperDialog(null)}
					onSelect={appendHelper}
				/>
			) : null}
			{modelSelectorOpen ? (
				<ModelSelectorDialog
					models={helpers.models}
					currentModelLabel={session.model}
					isSwitchingModel={isSwitchingModel || session.isStreaming}
					onClose={() => setModelSelectorOpen(false)}
					onSelect={(provider, modelId) => {
						void handleModelSelect(provider, modelId);
					}}
					errorMessage={localError}
				/>
			) : null}
			{thinkingSelectorOpen ? (
				<ThinkingSelectorDialog
					thinkingLevels={helpers.thinkingLevels}
					currentLevel={session.thinkingLevel}
					currentModelLabel={selectedModelLabel ?? session.model}
					isSwitchingThinking={isSwitchingThinking}
					onClose={() => setThinkingSelectorOpen(false)}
					onSelect={(level) => {
						void handleThinkingLevelSelect(level);
					}}
					errorMessage={localError}
				/>
			) : null}
		</div>
	);
}
