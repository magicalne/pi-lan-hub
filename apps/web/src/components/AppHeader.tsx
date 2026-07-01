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
			<h1>{title}</h1>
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
						☰
					</button>
					{copy}
				</div>
			) : (
				copy
			)}
			<div className="topbar-status">
				<div className={`status-pill ${statusClass(serverStatus)}`}>{serverStatus}</div>
				{primaryStatus ? <div className={`status-pill ${statusClass(primaryStatus)}`}>{primaryStatus}</div> : null}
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
