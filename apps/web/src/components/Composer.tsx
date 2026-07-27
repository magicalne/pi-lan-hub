import type { PromptMode, SessionHelpers, SessionRecord, ThinkingLevel } from "@pi-lan-hub/protocol";
import { formatThinkingLevelLabel } from "@pi-lan-hub/shared/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UiActionResult } from "../api.ts";
import { HelperSelectionDialog } from "./HelperSelectionDialog.tsx";
import { ModelSelectorDialog } from "./ModelSelectorDialog.tsx";
import { ThinkingSelectorDialog } from "./ThinkingSelectorDialog.tsx";

type HelperDialog = "commands" | "skills" | null;

interface ComposerProps {
	session: SessionRecord;
	helpers: SessionHelpers;
	focusSignal: number;
	isSending: boolean;
	isStopping: boolean;
	isDetaching: boolean;
	isSwitchingModel: boolean;
	isSwitchingThinking: boolean;
	onSend: (text: string, mode: PromptMode) => Promise<UiActionResult>;
	onStop: () => Promise<UiActionResult>;
	onDetach: () => Promise<UiActionResult>;
	onModelChange: (provider: string, modelId: string) => Promise<UiActionResult>;
	onThinkingLevelChange: (level: ThinkingLevel) => Promise<UiActionResult>;
}

export function Composer({
	session,
	helpers,
	focusSignal,
	isSending,
	isStopping,
	isDetaching,
	isSwitchingModel,
	isSwitchingThinking,
	onSend,
	onStop,
	onDetach,
	onModelChange,
	onThinkingLevelChange,
}: ComposerProps) {
	const [draft, setDraft] = useState("");
	const [queueMode, setQueueMode] = useState<"steer" | "followUp">("steer");
	const [helperDialog, setHelperDialog] = useState<HelperDialog>(null);
	const [modelSelectorOpen, setModelSelectorOpen] = useState(false);
	const [thinkingSelectorOpen, setThinkingSelectorOpen] = useState(false);
	const [localError, setLocalError] = useState<string>();
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	const busy = session.isStreaming;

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

	const placeholder = !busy
		? "Message the agent…"
		: queueMode === "steer"
			? "Steer the running agent…"
			: "Queue a follow-up…";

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

	// Grow the textarea with content up to four rows, then scroll internally.
	// biome-ignore lint/correctness/useExhaustiveDependencies: draft is an intentional re-run trigger; the resize reads scrollHeight, not the value.
	useEffect(() => {
		const textarea = textareaRef.current;
		if (!textarea) return;
		textarea.style.height = "0px";
		textarea.style.height = `${Math.min(textarea.scrollHeight, 112)}px`;
	}, [draft]);

	// Focus after an explicit attach-and-prompt flow.
	useEffect(() => {
		if (focusSignal > 0) {
			textareaRef.current?.focus();
		}
	}, [focusSignal]);

	function appendHelper(insertText: string) {
		setDraft((current) => (current.trim() ? `${current.trimEnd()} ${insertText}` : insertText));
		setHelperDialog(null);
		textareaRef.current?.focus();
	}

	const handleSend = useCallback(async () => {
		if (!draft.trim()) return;
		setLocalError(undefined);
		const result = await onSend(draft, busy ? queueMode : "normal");
		if (!result.ok) {
			setLocalError(result.error);
			return;
		}
		setDraft("");
		setHelperDialog(null);
	}, [busy, draft, onSend, queueMode]);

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
		<div className="composer">
			<div className="composer-tools">
				<button
					type="button"
					className="helper-chip"
					onClick={() => setHelperDialog("commands")}
					data-testid="commands-trigger"
				>
					/ Commands
				</button>
				<button
					type="button"
					className="helper-chip"
					onClick={() => setHelperDialog("skills")}
					data-testid="skills-trigger"
				>
					Skills
				</button>
				<button
					type="button"
					className="helper-chip"
					onClick={() => setModelSelectorOpen(true)}
					data-testid="model-trigger"
				>
					{selectedModelLabel ?? session.model ?? "Model"}
				</button>
				<button
					type="button"
					className="helper-chip"
					onClick={() => setThinkingSelectorOpen(true)}
					data-testid="thinking-trigger"
					disabled={helpers.thinkingLevels.length === 0}
				>
					{selectedThinkingLabel}
				</button>
				<button
					type="button"
					className="helper-chip"
					onClick={() => void handleDetach()}
					disabled={isDetaching}
					data-testid="detach-session"
				>
					{isDetaching ? "Detaching…" : "Detach"}
				</button>
			</div>

			{busy ? (
				<div className="mode-row composer-mode" role="tablist" aria-label="Prompt mode while agent is busy">
					<button
						type="button"
						role="tab"
						aria-selected={queueMode === "steer"}
						className={queueMode === "steer" ? "mode active" : "mode"}
						onClick={() => setQueueMode("steer")}
					>
						Steer
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={queueMode === "followUp"}
						className={queueMode === "followUp" ? "mode active" : "mode"}
						onClick={() => setQueueMode("followUp")}
					>
						Follow-up
					</button>
				</div>
			) : null}

			<div className="composer-row">
				<textarea
					ref={textareaRef}
					rows={1}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							void handleSend();
						}
					}}
					placeholder={placeholder}
					aria-label="Prompt the agent"
					data-testid="composer-input"
				/>
				<button
					type="button"
					className="primary-button composer-send"
					onClick={() => void handleSend()}
					disabled={!draft.trim() || isSending}
					aria-label={isSending ? "Sending prompt" : "Send prompt"}
					data-testid="composer-send"
				>
					{isSending ? "…" : "↑"}
				</button>
				{busy ? (
					<button
						type="button"
						className="icon-button stop-icon"
						onClick={() => void handleStop()}
						disabled={isStopping}
						data-testid="composer-stop"
						aria-label="Stop agent"
						title={isStopping ? "Stopping…" : "Stop"}
					>
						⏻
					</button>
				) : null}
			</div>

			{localError ? (
				<div className="error-banner composer-error" data-testid="composer-error">
					{localError}
				</div>
			) : null}

			{helperDialog === "commands" ? (
				<HelperSelectionDialog
					dataTestId="commands-selector-dialog"
					ariaLabel="Choose command helper"
					closeLabel="Close commands selector"
					title="Slash commands"
					description="Insert a command into your draft."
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
					title="Skills"
					description="Insert a skill into your draft."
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
