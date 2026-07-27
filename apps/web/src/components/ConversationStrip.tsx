import type { SessionRecord } from "@pi-lan-hub/protocol";
import { abbreviatePath } from "@pi-lan-hub/shared/browser";
import { statusClass } from "../format.ts";

interface ConversationStripProps {
	session: SessionRecord;
	projectName?: string;
	primaryStatus: string;
	badges: string[];
}

export function ConversationStrip({ session, projectName, primaryStatus, badges }: ConversationStripProps) {
	return (
		<section className="conversation-strip" aria-label="Current session">
			<div className="conversation-title-block">
				<div className="conversation-title-row">
					<h2>{session.sessionName ?? projectName ?? session.projectName}</h2>
					<span className={`signal ${statusClass(primaryStatus)}`}>{primaryStatus}</span>
				</div>
				<div className="conversation-subtitle">
					{session.harness.label} · {abbreviatePath(session.cwd, 4)}
				</div>
				{badges.length ? <div className="badge-row">{badges.join(" · ")}</div> : null}
			</div>
		</section>
	);
}
