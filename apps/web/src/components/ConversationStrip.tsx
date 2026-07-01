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
					<span className={`status-pill ${statusClass(primaryStatus)}`}>{primaryStatus}</span>
				</div>
				<div className="conversation-subtitle">
					{session.harness.label} · {abbreviatePath(session.cwd, 4)}
				</div>
				<div className="badge-row">
					{badges.map((badge) => (
						<span key={badge} className="badge">
							{badge}
						</span>
					))}
				</div>
			</div>
		</section>
	);
}
