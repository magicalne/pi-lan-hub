import type { SessionRecord } from "@pi-lan-hub/protocol";
import { abbreviatePath, sessionPrimaryStatus, truncateLabel } from "@pi-lan-hub/shared/browser";
import { activeTone, compactNumber, relativeTime, sessionSubtitle, statusClass } from "../format.ts";

export function SessionTab({
	session,
	selected,
	onSelect,
}: {
	session: SessionRecord;
	selected: boolean;
	onSelect: () => void;
}) {
	const primaryStatus = sessionPrimaryStatus(session);
	const metrics = session.metrics;
	const compact = !selected;
	return (
		<button
			type="button"
			className={`session-tab ${activeTone(session)} ${selected ? "selected" : "compact"}`}
			onClick={onSelect}
			data-testid={`session-tab-${session.sessionInstanceId}`}
		>
			<span className="session-rail" aria-hidden="true" />
			<span className="session-tab-main">
				<span className="session-tab-top">
					<span className="session-tab-title">{truncateLabel(session.projectName, 22)}</span>
					<span className="session-tab-indicators">
						<span className="badge session-tab-harness">{session.harness.label}</span>
						<span className={`status-pill small ${statusClass(primaryStatus)}`}>{primaryStatus}</span>
					</span>
				</span>
				{compact ? (
					<span className="session-tab-compact-meta">
						{[
							session.sessionName,
							relativeTime(session.lastEventAt || session.modifiedAt),
							abbreviatePath(session.cwd, 2),
						]
							.filter(Boolean)
							.join(" · ")}
					</span>
				) : (
					<>
						<span className="session-tab-subtitle">{truncateLabel(sessionSubtitle(session), 34)}</span>
						<span className="session-tab-path">{abbreviatePath(session.cwd, 3)}</span>
						<span className="session-tab-metrics mono">
							{session.model ?? "model n/a"} · ctx {compactNumber(metrics.contextTokens)}/
							{compactNumber(metrics.contextWindow)}
						</span>
					</>
				)}
			</span>
		</button>
	);
}
