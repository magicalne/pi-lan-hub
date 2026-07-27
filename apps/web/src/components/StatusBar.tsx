import type { SessionRecord } from "@pi-lan-hub/protocol";
import { abbreviatePath } from "@pi-lan-hub/shared/browser";
import { compactControlState, compactNumber, formatUsd, relativeTime } from "../format.ts";

export function StatusBar({ session, onExpand }: { session: SessionRecord; onExpand?: () => void }) {
	const metrics = session.metrics;
	const contextSummary =
		metrics.contextWindow && metrics.contextPercent != null
			? `${metrics.contextPercent.toFixed(1)}%/${compactNumber(metrics.contextWindow)}`
			: metrics.contextWindow
				? `--/${compactNumber(metrics.contextWindow)}`
				: "n/a";
	const pathSummary = abbreviatePath(session.cwd, 3);
	const queueSummary = `S${session.queueSteerCount}/F${session.queueFollowUpCount}`;
	const fullStatusText = [
		metrics.gitBranch ? `${pathSummary}@${metrics.gitBranch}` : pathSummary,
		`↑${compactNumber(metrics.inputTokens)} ↓${compactNumber(metrics.outputTokens)} T${compactNumber(metrics.totalTokens)}`,
		formatUsd(metrics.estimatedCostUsd),
		`ctx ${contextSummary}/${compactNumber(metrics.contextRemaining)}`,
		`${compactControlState(session)} ${queueSummary}`,
		session.harness.label,
		session.model ?? "model n/a",
		session.thinkingLevel,
		relativeTime(session.lastEventAt || session.modifiedAt),
	]
		.filter(Boolean)
		.join(" · ");
	const ctxGroup = `ctx ${contextSummary}`;
	const ctxPercent =
		metrics.contextWindow && metrics.contextPercent != null
			? `${metrics.contextPercent.toFixed(1)}%`
			: metrics.contextWindow
				? "--"
				: null;
	const ctxWindow = metrics.contextWindow ? compactNumber(metrics.contextWindow) : null;
	const stateGroup = `${compactControlState(session)} ${queueSummary}`;
	const harnessGroup = session.harness.label;
	const modelGroup = session.model ?? "model n/a";
	const thinkingGroup = session.thinkingLevel ? `think ${session.thinkingLevel}` : null;
	const tone = compactControlState(session);
	return (
		<button type="button" className="status-bar" data-testid="status-bar" onClick={onExpand} title={fullStatusText}>
			<span className="status-line mono muted-small" data-testid="status-bar-line">
				<span className="status-seg status-seg-project">
					<span className="status-seg-path">{pathSummary}</span>
					{metrics.gitBranch ? <span className="status-seg-branch">@{metrics.gitBranch}</span> : null}
				</span>
				<span className="status-seg status-seg-ctx">
					{ctxPercent ? (
						<>
							ctx {ctxPercent}
							{ctxWindow ? <span className="status-ctx-detail">/{ctxWindow}</span> : null}
						</>
					) : (
						ctxGroup
					)}
				</span>
				<span className={`status-seg status-state status-state-${tone}`}>{stateGroup}</span>
				<span className="status-seg status-seg-harness">{harnessGroup}</span>
				<span className="status-seg status-seg-model">{modelGroup}</span>
				{thinkingGroup ? <span className="status-seg status-seg-thinking">{thinkingGroup}</span> : null}
				<span className="status-tail muted-small">
					{" "}
					· {formatUsd(metrics.estimatedCostUsd)} · {relativeTime(session.lastEventAt || session.modifiedAt)}
				</span>
			</span>
		</button>
	);
}
