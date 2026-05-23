import type { UiActionResult } from "../api.ts";

export function NodeActionsSheet({
	onClose,
	onRestart,
	isRestarting,
	errorMessage,
}: {
	onClose: () => void;
	onRestart: () => Promise<UiActionResult>;
	isRestarting: boolean;
	errorMessage?: string;
}) {
	return (
		<div className="sheet-layer" data-testid="node-actions-sheet">
			<button type="button" className="sheet-backdrop" onClick={onClose} aria-label="Close node actions" />
			<section className="prompt-sheet compact-sheet" aria-label="Node actions">
				<div className="sheet-handle" aria-hidden="true" />
				<div className="sheet-head">
					<div>
						<div className="sheet-kicker">Node actions</div>
						<h2>Restart this node?</h2>
					</div>
					<button type="button" className="icon-button" onClick={onClose} aria-label="Close node actions">
						×
					</button>
				</div>
				<div className="attach-copy node-actions-copy">
					<p>
						The service will relaunch on the same port. Your browser should reconnect automatically after a short pause.
					</p>
					<p>Any attached live session will disconnect briefly while the node restarts.</p>
				</div>
				<div className="sheet-actions">
					<button type="button" className="secondary-button" onClick={onClose}>
						Cancel
					</button>
					<button
						type="button"
						className="primary-button"
						onClick={() => void onRestart()}
						disabled={isRestarting}
						data-testid="restart-node-confirm"
					>
						{isRestarting ? "Restarting…" : "Restart node"}
					</button>
				</div>
				{errorMessage ? <div className="error-banner">{errorMessage}</div> : null}
			</section>
		</div>
	);
}
