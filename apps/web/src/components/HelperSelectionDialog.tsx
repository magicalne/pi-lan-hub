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
	kicker,
	title,
	description,
	leadTitle,
	leadDescription,
	searchPlaceholder,
	sections,
	onClose,
	onSelect,
}: {
	dataTestId: string;
	ariaLabel: string;
	closeLabel: string;
	kicker: string;
	title: string;
	description: string;
	leadTitle: string;
	leadDescription: string;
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
			kicker={kicker}
			title={title}
			description={description}
			query={query}
			onQueryChange={setQuery}
			searchPlaceholder={searchPlaceholder}
			onClose={onClose}
			lead={
				<div className="model-current-card dimmed">
					<div className="model-current-top">
						<span className="model-current-kicker">Prompt helper</span>
						<span className="status-pill gray">insert into draft</span>
					</div>
					<div className="model-current-title">{leadTitle}</div>
					<div className="model-current-meta">{leadDescription}</div>
				</div>
			}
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
								<span className="status-pill gray">insert</span>
							</div>
							<div className="model-option-title">{item.title}</div>
							<div className="model-option-subtitle mono">{item.insertText}</div>
							{item.description ? <div className="model-option-note">{item.description}</div> : null}
						</button>
					))}
				</div>
			))}
		</SelectorDialogFrame>
	);
}
