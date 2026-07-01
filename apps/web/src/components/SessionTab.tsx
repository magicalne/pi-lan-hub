import type { ProjectRuntimeSummary, ProjectSummary, SessionRecord } from "@pi-lan-hub/protocol";
import { abbreviatePath, isSessionActive, sessionPrimaryStatus, truncateLabel } from "@pi-lan-hub/shared/browser";
import { relativeTime, statusClass } from "../format.ts";

function runtimeStatus(session: SessionRecord | undefined, runtime: ProjectRuntimeSummary) {
	if (session) return sessionPrimaryStatus(session);
	if (runtime.status === "offline") return "offline";
	if (runtime.controlState === "attached") return runtime.isStreaming ? "busy" : "attached";
	return "read-only";
}

export function SessionTab({
	project,
	selectedSessionId,
	sessionsById,
	onSelectSession,
}: {
	project: ProjectSummary;
	selectedSessionId: string;
	sessionsById: Map<string, SessionRecord>;
	onSelectSession: (sessionInstanceId: string) => void;
}) {
	const selectedProject = project.runtimes.some((runtime) => runtime.sessionInstanceId === selectedSessionId);
	const selectedRuntime = selectedProject
		? project.runtimes.find((runtime) => runtime.sessionInstanceId === selectedSessionId)
		: project.runtimes[0];
	const selectedSession = selectedRuntime ? sessionsById.get(selectedRuntime.sessionInstanceId) : undefined;
	const activeProject = project.runtimes.some((runtime) => {
		const session = sessionsById.get(runtime.sessionInstanceId);
		return session ? isSessionActive(session) : runtime.controlState === "attached" || runtime.isStreaming;
	});

	return (
		<div
			className={`session-tab project-tab ${activeProject ? "purple" : "gray"} ${selectedProject ? "selected" : "compact"}`}
		>
			<span className="session-rail" aria-hidden="true" />
			<div className="session-tab-main">
				<div className="session-tab-top">
					<div className="project-tab-header">
						<span className="session-tab-title">{truncateLabel(project.projectName, 22)}</span>
						{selectedSession ? <span className="project-tab-path">{abbreviatePath(project.cwd, 3)}</span> : null}
					</div>
					{selectedRuntime ? <span className="status-pill small purple">{selectedRuntime.label}</span> : null}
				</div>
				<div className="project-runtime-list">
					{project.runtimes.map((runtime) => {
						const session = sessionsById.get(runtime.sessionInstanceId);
						const selected = runtime.sessionInstanceId === selectedSessionId;
						const status = runtimeStatus(session, runtime);
						return (
							<button
								key={runtime.sessionInstanceId}
								type="button"
								className={`project-runtime-button ${selected ? "selected" : ""}`}
								onClick={() => onSelectSession(runtime.sessionInstanceId)}
								data-testid={`session-tab-${runtime.sessionInstanceId}`}
								aria-label={`${project.projectName} ${runtime.label} ${runtime.sessionName ?? "session"}`}
							>
								<span className="project-runtime-top">
									<span className="badge session-tab-harness">{runtime.label}</span>
									<span className={`status-pill small ${statusClass(status)}`}>{status}</span>
								</span>
								<span className="project-runtime-meta">
									{[runtime.sessionName ?? "session", relativeTime(runtime.lastActivityAt)].join(" · ")}
								</span>
							</button>
						);
					})}
				</div>
			</div>
		</div>
	);
}
