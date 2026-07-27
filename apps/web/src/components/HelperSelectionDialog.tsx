import { useMemo, useState } from "react";
import { SelectorDialogFrame } from "./SelectorDialogFrame.tsx";

export type HelperSelectionItem = {
	key: string;
	title: string;
	insertText: string;
	description?: string;
	kindLabel: string;
	accent?: "native" | "default";
	dataTestId?: string;
};

export type HelperSelectionSection = {
	title: string;
	emptyMessage: string;
	items: HelperSelectionItem[];
};

function helperSearchText(item: HelperSelectionItem): string {
	return [item.title, item.insertText, item.description, item.kindLabel].filter(Boolean).join(" ").toLowerCase();
}

export function HelperSelectionDialog({
	dataTestId,
	ariaLabel,
	closeLabel,
	title,
	description,
	searchPlaceholder,
	sections,
	onClose,
	onSelect,
}: {
	dataTestId: string;
	ariaLabel: string;
	closeLabel: string;
	title: string;
	description: string;
	searchPlaceholder: string;
	sections: HelperSelectionSection[];
	onClose: () => void;
	onSelect: (insertText: string) => void;
}) {
	const [query, setQuery] = useState("");

	const filteredSections = useMemo(() => {
		const normalizedQuery = query.trim().toLowerCase();
		if (!normalizedQuery) return sections;
		return sections.map((section) => ({
			...section,
			items: section.items.filter((item) => helperSearchText(item).includes(normalizedQuery)),
		}));
	}, [query, sections]);

	const totalMatches = filteredSections.reduce((count, section) => count + section.items.length, 0);

	return (
		<SelectorDialogFrame
			dataTestId={dataTestId}
			ariaLabel={ariaLabel}
			closeLabel={closeLabel}
			title={title}
			description={description}
			query={query}
			onQueryChange={setQuery}
			searchPlaceholder={searchPlaceholder}
			onClose={onClose}
		>
			{totalMatches === 0 ? <div className="model-empty">No helpers matched this search.</div> : null}
			{filteredSections.map((section) => (
				<div className="model-section" key={section.title}>
					<div className="model-section-title">{section.title}</div>
					{section.items.length === 0 ? <div className="model-empty">{section.emptyMessage}</div> : null}
					{section.items.map((item) => (
						<button
							type="button"
							key={item.key}
							className={`model-option-card helper-selection-option ${item.accent === "native" ? "helper-selection-native" : ""}`}
							onClick={() => onSelect(item.insertText)}
							data-testid={item.dataTestId}
						>
							<div className="model-option-top">
								<span className="model-provider-pill">{item.kindLabel}</span>
							</div>
							<div className="model-option-title">{item.title}</div>
							{item.insertText && item.insertText.trim() !== item.title.trim() ? (
								<div className="model-option-subtitle mono">{item.insertText}</div>
							) : null}
							{item.description ? <div className="model-option-note">{item.description}</div> : null}
						</button>
					))}
				</div>
			))}
		</SelectorDialogFrame>
	);
}
