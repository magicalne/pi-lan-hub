import type { SessionRecord } from "@pi-lan-hub/protocol";
import { StatusBar } from "./StatusBar.tsx";

interface BottomDockProps {
	session: SessionRecord;
	canRestartNode: boolean;
	isStopping: boolean;
	errorMessage?: string;
	onOpenNodeActions: () => void;
	onPromptTrigger: () => void;
	onStop: () => void;
}

export function BottomDock({
	session,
	canRestartNode,
	isStopping,
	errorMessage,
	onOpenNodeActions,
	onPromptTrigger,
	onStop,
}: BottomDockProps) {
	const attached = session.controlState === "attached";
	const label = !attached ? "Attach to prompt" : session.isStreaming ? "Steer agent" : "+ New prompt";
	return (
		<section className="bottom-dock" data-testid="bottom-dock">
			{!attached ? (
				<div className="readonly-strip" data-testid="readonly-strip">
					<span aria-hidden="true">⚠</span>
					<span>Read-only — attach to send prompts.</span>
				</div>
			) : null}
			<StatusBar session={session} onExpand={canRestartNode ? onOpenNodeActions : undefined} />
			<div className={`prompt-trigger-row ${session.isStreaming ? "busy" : ""}`}>
				<button
					type="button"
					className={`compose-pill ${
						!attached ? "compose-readonly" : session.isStreaming ? "compose-steer" : "compose-attached"
					}`}
					onClick={onPromptTrigger}
					data-testid={attached ? "prompt-trigger" : "attach-session"}
				>
					<span className="compose-pill-icon" aria-hidden="true">
						{!attached ? "⇘" : session.isStreaming ? "∼" : "+"}
					</span>
					<span className="compose-pill-label">{label}</span>
					<span className="compose-pill-trailing" aria-hidden="true">
						↑
					</span>
				</button>
				{attached && session.isStreaming ? (
					<button
						type="button"
						className="icon-button stop-icon"
						onClick={onStop}
						disabled={isStopping}
						data-testid="composer-stop"
						aria-label="Stop agent"
						title={isStopping ? "Stopping…" : "Stop"}
					>
						⏻
					</button>
				) : null}
			</div>
			{errorMessage ? <div className="error-banner dock-error">{errorMessage}</div> : null}
		</section>
	);
}
