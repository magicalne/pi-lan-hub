import type { ThinkingLevel } from "@pi-lan-hub/protocol";
import {
	THINKING_LEVEL_DESCRIPTIONS,
	THINKING_LEVEL_LABELS,
	formatThinkingLevelLabel,
} from "@pi-lan-hub/shared/browser";
import { useMemo, useState } from "react";
import { SelectorDialogFrame } from "./SelectorDialogFrame.tsx";

function thinkingSearchText(level: ThinkingLevel): string {
	return [level, THINKING_LEVEL_LABELS[level], THINKING_LEVEL_DESCRIPTIONS[level]].join(" ").toLowerCase();
}

export function ThinkingSelectorDialog({
	thinkingLevels,
	currentLevel,
	currentModelLabel,
	isSwitchingThinking,
	onClose,
	onSelect,
	errorMessage,
}: {
	thinkingLevels: ThinkingLevel[];
	currentLevel?: string;
	currentModelLabel?: string;
	isSwitchingThinking: boolean;
	onClose: () => void;
	onSelect: (level: ThinkingLevel) => void;
	errorMessage?: string;
}) {
	const [query, setQuery] = useState("");

	const filteredLevels = useMemo(() => {
		const normalizedQuery = query.trim().toLowerCase();
		if (!normalizedQuery) return thinkingLevels;
		return thinkingLevels.filter((level) => thinkingSearchText(level).includes(normalizedQuery));
	}, [query, thinkingLevels]);

	const selectedLevel = useMemo(() => {
		if (!currentLevel) return undefined;
		return thinkingLevels.find((level) => level === currentLevel);
	}, [currentLevel, thinkingLevels]);

	return (
		<SelectorDialogFrame
			dataTestId="thinking-selector-dialog"
			ariaLabel="Choose thinking level"
			closeLabel="Close thinking selector"
			kicker="Thinking level"
			title="Reasoning depth"
			description="Uses the same runtime thinking-level rules as the coding agent, including model-specific support and x-high availability."
			query={query}
			onQueryChange={setQuery}
			searchPlaceholder="Search thinking levels..."
			onClose={onClose}
			errorMessage={errorMessage}
			lead={
				selectedLevel ? (
					<div className="model-current-card">
						<div className="model-current-top">
							<span className="model-current-kicker">Current session thinking</span>
							<span className="status-pill purple">selected</span>
						</div>
						<div className="model-current-title">{formatThinkingLevelLabel(selectedLevel)}</div>
						<div className="model-current-meta">
							{currentModelLabel ? `${currentModelLabel} · ` : ""}
							{THINKING_LEVEL_DESCRIPTIONS[selectedLevel]}
						</div>
					</div>
				) : currentLevel ? (
					<div className="model-current-card dimmed">
						<div className="model-current-top">
							<span className="model-current-kicker">Current session thinking</span>
							<span className="status-pill amber">outside supported list</span>
						</div>
						<div className="model-current-title">{formatThinkingLevelLabel(currentLevel)}</div>
						<div className="model-current-meta">The current model may have clamped this level or changed support.</div>
					</div>
				) : null
			}
		>
			<div className="model-section">
				<div className="model-section-title">Available levels</div>
				{filteredLevels.length === 0 ? (
					<div className="model-empty">No thinking levels matched this search.</div>
				) : null}
				{filteredLevels.map((level) => (
					<button
						type="button"
						key={level}
						className={`model-option-card ${currentLevel === level ? "selected" : ""}`}
						onClick={() => onSelect(level)}
						disabled={isSwitchingThinking}
					>
						<div className="model-option-top">
							<span className="model-provider-pill">thinking</span>
							<span className={`status-pill ${currentLevel === level ? "purple" : "gray"}`}>
								{currentLevel === level ? "selected" : "tap to switch"}
							</span>
						</div>
						<div className="model-option-title">{formatThinkingLevelLabel(level)}</div>
						<div className="model-option-subtitle mono">{level === "xhigh" ? "x-high" : level}</div>
						<div className="model-option-note">{THINKING_LEVEL_DESCRIPTIONS[level]}</div>
					</button>
				))}
			</div>
		</SelectorDialogFrame>
	);
}
