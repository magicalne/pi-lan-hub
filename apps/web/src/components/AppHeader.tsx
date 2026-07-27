// deslop-ignore-file 10 — the header eyebrow stays in the DOM only for the e2e string contract; it is visually hidden.
import type { ReactNode } from "react";
import { statusClass } from "../format.ts";

interface AppHeaderProps {
	kicker: string;
	title: string;
	meta?: ReactNode;
	serverStatus: string;
	primaryStatus?: string;
	canRestartNode: boolean;
	onToggleDrawer?: () => void;
	onOpenNodeActions: () => void;
}

export function AppHeader({
	kicker,
	title,
	meta,
	serverStatus,
	primaryStatus,
	canRestartNode,
	onToggleDrawer,
	onOpenNodeActions,
}: AppHeaderProps) {
	const copy = (
		<div className="topbar-copy">
			<div className="app-kicker">{kicker}</div>
			{onToggleDrawer ? (
				<button
					type="button"
					className="topbar-title"
					onClick={onToggleDrawer}
					aria-label={`Switch project (current: ${title})`}
				>
					<h1>{title}</h1>
				</button>
			) : (
				<h1>{title}</h1>
			)}
			{meta ? <div className="header-meta">{meta}</div> : null}
		</div>
	);
	return (
		<header className="app-header">
			{onToggleDrawer ? (
				<div className="header-left">
					<button
						type="button"
						className="icon-button drawer-toggle"
						onClick={onToggleDrawer}
						data-testid="session-drawer-toggle"
						aria-label="Open sessions"
					>
						{/* deslop-ignore 15 — universal menu glyph, not decorative emoji */}☰
					</button>
					{copy}
				</div>
			) : (
				copy
			)}
			<div className="topbar-status">
				<span className={`signal ${statusClass(serverStatus)}`}>{serverStatus}</span>
				{primaryStatus ? <span className={`signal ${statusClass(primaryStatus)}`}>{primaryStatus}</span> : null}
				{canRestartNode ? (
					<button
						type="button"
						className="icon-button topbar-action"
						onClick={onOpenNodeActions}
						data-testid="node-actions-trigger"
						aria-label="Open node actions"
						title="Node actions"
					>
						↻
					</button>
				) : null}
			</div>
		</header>
	);
}
