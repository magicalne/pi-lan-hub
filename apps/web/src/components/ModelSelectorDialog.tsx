import type { ModelOption } from "@pi-lan-hub/protocol";
import { useMemo, useState } from "react";
import { compactNumber } from "../format.ts";
import { SelectorDialogFrame } from "./SelectorDialogFrame.tsx";

function modelSearchText(model: ModelOption): string {
	return [model.label, model.provider, model.modelId, model.settingsRef].filter(Boolean).join(" ").toLowerCase();
}

export function ModelSelectorDialog({
	models,
	currentModelLabel,
	isSwitchingModel,
	onClose,
	onSelect,
	errorMessage,
}: {
	models: ModelOption[];
	currentModelLabel?: string;
	isSwitchingModel: boolean;
	onClose: () => void;
	onSelect: (provider: string, modelId: string) => void;
	errorMessage?: string;
}) {
	const [query, setQuery] = useState("");

	const filteredModels = useMemo(() => {
		const normalizedQuery = query.trim().toLowerCase();
		if (!normalizedQuery) return models;
		return models.filter((model) => modelSearchText(model).includes(normalizedQuery));
	}, [models, query]);

	const selectedModel = filteredModels.find((model) => model.selected) ?? models.find((model) => model.selected);
	const selectableModels = filteredModels.filter((model) => model.selectable !== false);
	const unavailableModels = filteredModels.filter((model) => model.selectable === false);
	const currentModelOutsideList = Boolean(currentModelLabel && !selectedModel);

	return (
		<SelectorDialogFrame
			dataTestId="model-selector-dialog"
			ariaLabel="Choose model"
			closeLabel="Close model selector"
			kicker="Model selection"
			title="Models from settings.json"
			description="Large touch targets, full-screen browsing, and clear disabled reasons for unavailable models."
			query={query}
			onQueryChange={setQuery}
			searchPlaceholder="Search models, providers, or settings refs..."
			onClose={onClose}
			errorMessage={errorMessage}
			lead={
				selectedModel ? (
					<div className="model-current-card">
						<div className="model-current-top">
							<span className="model-current-kicker">Current session model</span>
							<span className="status-pill purple">selected</span>
						</div>
						<div className="model-current-title">{selectedModel.label}</div>
						<div className="model-current-meta mono">
							{selectedModel.provider}/{selectedModel.modelId}
						</div>
					</div>
				) : currentModelOutsideList ? (
					<div className="model-current-card dimmed">
						<div className="model-current-top">
							<span className="model-current-kicker">Current session model</span>
							<span className="status-pill amber">outside settings list</span>
						</div>
						<div className="model-current-title">{currentModelLabel}</div>
						<div className="model-current-meta">This session is using a model that is not listed in settings.json.</div>
					</div>
				) : null
			}
		>
			<div className="model-section">
				<div className="model-section-title">Selectable</div>
				{selectableModels.length === 0 ? (
					<div className="model-empty">No selectable models matched this search.</div>
				) : null}
				{selectableModels.map((model) => {
					const value = `${model.provider}/${model.modelId}`;
					return (
						<button
							type="button"
							key={`${value}:${model.settingsRef ?? ""}`}
							className={`model-option-card ${model.selected ? "selected" : ""}`}
							onClick={() => onSelect(model.provider, model.modelId)}
							disabled={isSwitchingModel}
						>
							<div className="model-option-top">
								<span className="model-provider-pill">{model.provider}</span>
								<span className={`status-pill ${model.selected ? "purple" : "gray"}`}>
									{model.selected ? "selected" : "tap to switch"}
								</span>
							</div>
							<div className="model-option-title">{model.label}</div>
							<div className="model-option-subtitle mono">{value}</div>
							<div className="model-option-meta">
								<span>{compactNumber(model.contextWindow)} context</span>
								<span>{model.reasoning ? "reasoning" : "standard"}</span>
								{model.settingsRef && model.settingsRef !== value ? <span>{model.settingsRef}</span> : null}
							</div>
						</button>
					);
				})}
			</div>

			<div className="model-section">
				<div className="model-section-title">Unavailable</div>
				{unavailableModels.length === 0 ? (
					<div className="model-empty">All settings.json entries matched the current runtime.</div>
				) : null}
				{unavailableModels.map((model) => (
					<div
						key={`${model.provider}/${model.modelId}:${model.settingsRef ?? ""}`}
						className="model-option-card unavailable"
					>
						<div className="model-option-top">
							<span className="model-provider-pill">{model.provider}</span>
							<span className="status-pill amber">unavailable</span>
						</div>
						<div className="model-option-title">{model.label}</div>
						<div className="model-option-subtitle mono">
							{model.settingsRef ?? `${model.provider}/${model.modelId}`}
						</div>
						<div className="model-option-note">{model.unavailableReason}</div>
					</div>
				))}
			</div>
		</SelectorDialogFrame>
	);
}
