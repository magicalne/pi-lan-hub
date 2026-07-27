import type { PromptMode, SessionHelpers, SessionRecord, ThinkingLevel } from "@pi-lan-hub/protocol";
import type { UiActionResult } from "../api.ts";
import { Composer } from "./Composer.tsx";
import { StatusBar } from "./StatusBar.tsx";

interface BottomDockProps {
	session: SessionRecord;
	helpers: SessionHelpers;
	canRestartNode: boolean;
	focusSignal: number;
	isSending: boolean;
	isStopping: boolean;
	isDetaching: boolean;
	isSwitchingModel: boolean;
	isSwitchingThinking: boolean;
	errorMessage?: string;
	onOpenNodeActions: () => void;
	onAttachRequest: () => void;
	onSend: (text: string, mode: PromptMode) => Promise<UiActionResult>;
	onStop: () => Promise<UiActionResult>;
	onDetach: () => Promise<UiActionResult>;
	onModelChange: (provider: string, modelId: string) => Promise<UiActionResult>;
	onThinkingLevelChange: (level: ThinkingLevel) => Promise<UiActionResult>;
}

export function BottomDock({
	session,
	helpers,
	canRestartNode,
	focusSignal,
	isSending,
	isStopping,
	isDetaching,
	isSwitchingModel,
	isSwitchingThinking,
	errorMessage,
	onOpenNodeActions,
	onAttachRequest,
	onSend,
	onStop,
	onDetach,
	onModelChange,
	onThinkingLevelChange,
}: BottomDockProps) {
	const attached = session.controlState === "attached";
	return (
		<section className="bottom-dock" data-testid="bottom-dock">
			<StatusBar session={session} onExpand={canRestartNode ? onOpenNodeActions : undefined} />
			{attached ? (
				<Composer
					key={session.sessionInstanceId}
					session={session}
					helpers={helpers}
					focusSignal={focusSignal}
					isSending={isSending}
					isStopping={isStopping}
					isDetaching={isDetaching}
					isSwitchingModel={isSwitchingModel}
					isSwitchingThinking={isSwitchingThinking}
					onSend={onSend}
					onStop={onStop}
					onDetach={onDetach}
					onModelChange={onModelChange}
					onThinkingLevelChange={onThinkingLevelChange}
				/>
			) : (
				<div className="prompt-trigger-row">
					<button
						type="button"
						className="compose-pill compose-readonly"
						onClick={onAttachRequest}
						data-testid="attach-session"
					>
						{/* deslop-ignore 15 — functional state signal, not decorative emoji */}
						<span className="compose-pill-icon" aria-hidden="true">
							⚠
						</span>
						<span className="compose-pill-label">Read-only — attach to prompt</span>
						<span className="compose-pill-trailing" aria-hidden="true">
							↑
						</span>
					</button>
				</div>
			)}
			{errorMessage ? <div className="error-banner dock-error">{errorMessage}</div> : null}
		</section>
	);
}
