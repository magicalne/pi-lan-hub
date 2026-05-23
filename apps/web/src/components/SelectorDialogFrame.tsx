import type { ReactNode } from "react";

export function SelectorDialogFrame({
	dataTestId,
	ariaLabel,
	closeLabel,
	kicker,
	title,
	description,
	query,
	onQueryChange,
	searchPlaceholder,
	onClose,
	lead,
	children,
	actionLabel = "Done",
	errorMessage,
}: {
	dataTestId: string;
	ariaLabel: string;
	closeLabel: string;
	kicker: string;
	title: string;
	description: string;
	query: string;
	onQueryChange: (value: string) => void;
	searchPlaceholder: string;
	onClose: () => void;
	lead?: ReactNode;
	children: ReactNode;
	actionLabel?: string;
	errorMessage?: string;
}) {
	return (
		<div className="model-selector-layer" data-testid={dataTestId}>
			<button
				type="button"
				className="sheet-backdrop model-selector-backdrop"
				onClick={onClose}
				aria-label={closeLabel}
			/>
			<section className="model-selector-panel" aria-label={ariaLabel}>
				<div className="model-selector-head">
					<div>
						<div className="sheet-kicker">{kicker}</div>
						<h3>{title}</h3>
						<p className="model-selector-copy">{description}</p>
					</div>
					<button type="button" className="icon-button" onClick={onClose} aria-label={closeLabel}>
						×
					</button>
				</div>

				{lead}

				<label className="model-selector-search">
					<span className="sr-only">Search options</span>
					<input
						value={query}
						onChange={(event) => onQueryChange(event.target.value)}
						placeholder={searchPlaceholder}
					/>
				</label>

				<div className="model-selector-body">{children}</div>

				<div className="model-selector-actions">
					<button type="button" className="secondary-button" onClick={onClose}>
						{actionLabel}
					</button>
				</div>
				{errorMessage ? <div className="error-banner model-selector-error">{errorMessage}</div> : null}
			</section>
		</div>
	);
}
