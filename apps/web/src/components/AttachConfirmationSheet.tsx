import type { SessionRecord } from "@pi-lan-hub/protocol";

interface AttachConfirmationSheetProps {
	session: SessionRecord;
	isAttaching: boolean;
	errorMessage?: string;
	onClose: () => void;
	onConfirm: () => void;
}

export function AttachConfirmationSheet({
	session,
	isAttaching,
	errorMessage,
	onClose,
	onConfirm,
}: AttachConfirmationSheetProps) {
	return (
		<div className="sheet-layer attach-layer" data-testid="attach-confirmation">
			<button type="button" className="sheet-backdrop" onClick={onClose} aria-label="Cancel attach" />
			<section className="prompt-sheet compact-sheet" aria-label="Attach confirmation">
				<div className="sheet-handle" aria-hidden="true" />
				<div className="sheet-head">
					<div>
						<div className="sheet-kicker">{session.harness.label} · Read-only session</div>
						<h2>Attach to this session?</h2>
					</div>
					<button type="button" className="icon-button" onClick={onClose} aria-label="Close attach dialog">
						×
					</button>
				</div>
				<div className="attach-copy">
					<p>
						This node will attach by spawning {session.harness.label} in RPC mode for the saved session. You can review
						history without attaching, but prompts require explicit control.
					</p>
					<p>
						If another controller is active, attaching may affect the live workflow. Confirm before sending prompts.
					</p>
				</div>
				<div className="sheet-actions">
					<button type="button" className="secondary-button" onClick={onClose}>
						Cancel
					</button>
					<button
						type="button"
						className="primary-button"
						onClick={onConfirm}
						disabled={isAttaching}
						data-testid="attach-confirm"
					>
						{isAttaching ? "Attaching…" : "Attach and prompt"}
					</button>
				</div>
				{errorMessage ? <div className="error-banner">{errorMessage}</div> : null}
			</section>
		</div>
	);
}
