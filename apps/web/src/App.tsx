// deslop-ignore-file 10 — the header eyebrow prop exists only to keep e2e-visible strings in the DOM; it renders visually hidden.
import type { SessionHelpers } from "@pi-lan-hub/protocol";
import {
	capabilitiesToLabels,
	selectSessionTabs,
	sessionPrimaryStatus,
	truncateLabel,
} from "@pi-lan-hub/shared/browser";
import { useCallback, useEffect, useMemo, useState } from "react";
import { actionError } from "./api.ts";
import { AppHeader } from "./components/AppHeader.tsx";
import { AttachConfirmationSheet } from "./components/AttachConfirmationSheet.tsx";
import { BottomDock } from "./components/BottomDock.tsx";
import { ChatHistory } from "./components/ChatHistory.tsx";
import { ConversationStrip } from "./components/ConversationStrip.tsx";
import { NodeActionsSheet } from "./components/NodeActionsSheet.tsx";
import { type ProjectEntryMode, ProjectEntrySheet } from "./components/ProjectEntrySheet.tsx";
import { SessionTab } from "./components/SessionTab.tsx";
import { useSessionActions } from "./hooks/useSessionActions.ts";
import { useBrowserConnection } from "./useBrowserConnection.ts";

export function App() {
	const { state, setState, serverStatus, connectionError } = useBrowserConnection();
	const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
	const [drawerOpen, setDrawerOpen] = useState(() => window.innerWidth >= 900);
	const [isDesktop, setIsDesktop] = useState(() => window.innerWidth >= 900);
	const [composerFocusSignal, setComposerFocusSignal] = useState(0);
	const [attachDialogOpen, setAttachDialogOpen] = useState(false);
	const [nodeActionsOpen, setNodeActionsOpen] = useState(false);
	const [projectEntryOpen, setProjectEntryOpen] = useState(false);
	const [projectEntryMode, setProjectEntryMode] = useState<ProjectEntryMode>("existing");
	const [sessionFilter, setSessionFilter] = useState("");

	const sessions = useMemo(() => selectSessionTabs(state.sessions), [state.sessions]);
	const sessionsById = useMemo(
		() => new Map(sessions.map((session) => [session.sessionInstanceId, session] as const)),
		[sessions],
	);
	const visibleProjectCount = state.projects.length;
	const visibleProjects = useMemo(() => {
		const query = sessionFilter.trim().toLowerCase();
		if (!query) return state.projects;
		return state.projects.filter((project) => {
			return [
				project.projectName,
				project.cwd,
				...project.runtimes.flatMap((runtime) => [runtime.label, runtime.runtimeId, runtime.sessionName]),
			]
				.filter(Boolean)
				.some((value) => value?.toLowerCase().includes(query));
		});
	}, [sessionFilter, state.projects]);
	const defaultSessionId = state.projects[0]?.runtimes[0]?.sessionInstanceId;
	const selectedSession = useMemo(
		() =>
			sessions.find((session) => session.sessionInstanceId === selectedSessionId) ??
			sessions.find((session) => session.sessionInstanceId === defaultSessionId) ??
			sessions[0] ??
			null,
		[sessions, selectedSessionId, defaultSessionId],
	);
	const selectedProject = useMemo(
		() =>
			state.projects.find((project) =>
				project.runtimes.some(
					(runtime) => runtime.sessionInstanceId === (selectedSession?.sessionInstanceId ?? selectedSessionId),
				),
			) ??
			state.projects[0] ??
			null,
		[state.projects, selectedSession, selectedSessionId],
	);
	const timeline = useMemo(
		() => (selectedSession ? (state.timelines[selectedSession.sessionInstanceId] ?? []) : []),
		[selectedSession, state.timelines],
	);
	const {
		helpersBySessionId,
		error: actionErrorMessage,
		setError: setActionErrorMessage,
		isSending,
		isAttaching,
		isDetaching,
		isStopping,
		isSwitchingModel,
		isSwitchingThinking,
		isRestarting,
		refreshHelpers: refreshSelectedHelpers,
		attach: handleAttach,
		detach: handleDetach,
		send: handleSend,
		stop: handleStop,
		changeModel: handleModelChange,
		changeThinkingLevel: handleThinkingLevelChange,
		restartNode: handleRestartNode,
		launchProject: handleProjectLaunch,
	} = useSessionActions({
		selectedSession,
		setState,
		setSelectedSessionId,
		focusComposer: () => setComposerFocusSignal((current) => current + 1),
		setAttachDialogOpen,
		setNodeActionsOpen,
		setProjectEntryOpen,
	});
	const helpers: SessionHelpers = selectedSession
		? (helpersBySessionId[selectedSession.sessionInstanceId] ?? {
				models: [],
				thinkingLevels: [],
				nativeCommands: [],
				slashCommands: [],
				skills: [],
				requiresAttach: selectedSession.controlState !== "attached",
			})
		: { models: [], thinkingLevels: [], nativeCommands: [], slashCommands: [], skills: [], requiresAttach: true };
	const deviceLabel = state.devices[0]?.label ?? state.devices[0]?.hostname ?? "agent node";
	const selectedSessionKey = selectedSession?.sessionInstanceId ?? null;
	const selectedSessionControlState = selectedSession?.controlState ?? "read-only";
	const selectedSessionModel = selectedSession?.model ?? "";
	const helperRefreshKey = `${selectedSessionKey ?? ""}:${selectedSessionControlState}:${selectedSessionModel}`;
	const displayError = actionErrorMessage ?? connectionError;
	const canRestartNode = state.meta.canRestart === true;

	useEffect(() => {
		let lastWidth = window.innerWidth;
		const onResize = () => {
			if (window.innerWidth === lastWidth) return;
			lastWidth = window.innerWidth;
			const desktop = window.innerWidth >= 900;
			setIsDesktop(desktop);
			setDrawerOpen(desktop);
		};
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	useEffect(() => {
		if (sessions.length === 0) {
			if (selectedSessionId !== null) {
				setSelectedSessionId(null);
			}
			return;
		}
		if (selectedSessionId && sessions.some((session) => session.sessionInstanceId === selectedSessionId)) {
			return;
		}
		const fallbackId = defaultSessionId ?? sessions[0]!.sessionInstanceId;
		setSelectedSessionId(fallbackId);
	}, [selectedSessionId, sessions, defaultSessionId]);

	useEffect(() => {
		const [sessionIdFromKey] = helperRefreshKey.split(":");
		if (!sessionIdFromKey) return;
		void refreshSelectedHelpers(sessionIdFromKey).catch((error) => {
			const result = actionError(error);
			setActionErrorMessage(result.error);
		});
	}, [helperRefreshKey, refreshSelectedHelpers, setActionErrorMessage]);

	useEffect(() => {
		if (!selectedSessionKey) return;
		setAttachDialogOpen(false);
	}, [selectedSessionKey]);

	const openProjectEntry = useCallback(
		(mode: ProjectEntryMode) => {
			setActionErrorMessage(undefined);
			setAttachDialogOpen(false);
			setProjectEntryMode(mode);
			setProjectEntryOpen(true);
			if (!isDesktop) {
				setDrawerOpen(false);
			}
		},
		[isDesktop, setActionErrorMessage],
	);

	const openAttachConfirmation = useCallback(() => {
		if (!selectedSession || selectedSession.controlState === "attached") return;
		setActionErrorMessage(undefined);
		setAttachDialogOpen(true);
	}, [selectedSession, setActionErrorMessage]);

	if (!selectedSession) {
		const emptyTitle = state.projects.length ? "No visible project" : "No session yet";
		const emptyMessage = state.projects.length
			? "Archived sessions are hidden from the drawer. Select a runtime entry or open a project folder on the node machine to continue."
			: "No sessions were found in the configured OMP / pi runtime homes. Open an existing project or create a new project folder on the node machine to start.";
		return (
			<div className={`app-shell empty-shell ${projectEntryOpen ? "sheet-open" : ""}`}>
				<AppHeader
					kicker="π node"
					title={emptyTitle}
					meta={deviceLabel}
					serverStatus={serverStatus}
					canRestartNode={canRestartNode}
					onOpenNodeActions={() => setNodeActionsOpen(true)}
				/>
				<main className="empty-view">
					<div className="empty-state">
						<div className="empty-state-title">{emptyTitle}</div>
						<div className="empty-state-hint">{emptyMessage}</div>
						<div className="empty-state-actions">
							<button
								type="button"
								className="secondary-button"
								onClick={() => openProjectEntry("existing")}
								data-testid="open-existing-project"
							>
								Open existing project
							</button>
							<button
								type="button"
								className="primary-button"
								onClick={() => openProjectEntry("create")}
								data-testid="create-project"
							>
								Create new project
							</button>
						</div>
						{displayError ? <div className="error-banner empty-state-error">{displayError}</div> : null}
					</div>
				</main>
				{projectEntryOpen ? (
					<ProjectEntrySheet
						deviceLabel={deviceLabel}
						mode={projectEntryMode}
						initialRuntimeId={state.projects[0]?.runtimes[0]?.runtimeId ?? sessions[0]?.harness.id}
						projects={state.projects}
						onClose={() => setProjectEntryOpen(false)}
						onResolved={handleProjectLaunch}
					/>
				) : null}
				{nodeActionsOpen ? (
					<NodeActionsSheet
						onClose={() => setNodeActionsOpen(false)}
						onRestart={handleRestartNode}
						isRestarting={isRestarting}
						errorMessage={displayError}
					/>
				) : null}
			</div>
		);
	}

	const primaryStatus = sessionPrimaryStatus(selectedSession);
	const badges = capabilitiesToLabels(selectedSession);

	return (
		<div className="app-shell">
			<AppHeader
				kicker={`π node · ${deviceLabel}`}
				title={truncateLabel(selectedProject?.projectName ?? selectedSession.projectName, 26)}
				meta={`${visibleProjectCount} projects · ${selectedSession.harness.label} · ${truncateLabel(selectedSession.sessionName ?? "session", 24)}`}
				serverStatus={serverStatus}
				primaryStatus={primaryStatus}
				canRestartNode={canRestartNode}
				onToggleDrawer={() => setDrawerOpen((current) => !current)}
				onOpenNodeActions={() => setNodeActionsOpen(true)}
			/>

			<div className="app-layout">
				<aside className={`sidebar ${drawerOpen ? "open" : ""}`} data-testid="session-tabs-sidebar">
					<div className="drawer-head">
						<div className="sidebar-title">Sessions</div>
						<div className="drawer-head-actions">
							<button
								type="button"
								className="secondary-button drawer-project-button"
								onClick={() => openProjectEntry("existing")}
								data-testid="open-project"
							>
								Open project
							</button>
							<button
								type="button"
								className="icon-button drawer-close"
								onClick={() => setDrawerOpen(false)}
								aria-label="Close sessions"
							>
								×
							</button>
						</div>
					</div>
					<label className="session-search">
						<span className="sr-only">Search projects</span>
						<input
							value={sessionFilter}
							onChange={(event) => setSessionFilter(event.target.value)}
							placeholder="Search projects or runtimes..."
							data-testid="session-search"
						/>
					</label>
					<div className="session-tab-list">
						{visibleProjects.map((project) => (
							<SessionTab
								key={project.cwd}
								project={project}
								selectedSessionId={selectedSession.sessionInstanceId}
								sessionsById={sessionsById}
								onSelectSession={(sessionInstanceId) => {
									setSelectedSessionId(sessionInstanceId);
									setActionErrorMessage(undefined);
									if (!isDesktop) {
										setDrawerOpen(false);
									}
								}}
							/>
						))}
					</div>
				</aside>
				{!isDesktop && drawerOpen ? (
					<button
						type="button"
						className="drawer-backdrop"
						onClick={() => setDrawerOpen(false)}
						aria-label="Close session drawer"
					/>
				) : null}

				<main className="conversation-pane">
					<ConversationStrip
						session={selectedSession}
						projectName={selectedProject?.projectName}
						primaryStatus={primaryStatus}
						badges={badges}
					/>

					<ChatHistory
						sessionKey={selectedSessionKey}
						timeline={timeline}
						attached={selectedSession.controlState === "attached"}
					/>

					<BottomDock
						session={selectedSession}
						helpers={helpers}
						canRestartNode={canRestartNode}
						focusSignal={composerFocusSignal}
						isSending={isSending}
						isStopping={isStopping}
						isDetaching={isDetaching}
						isSwitchingModel={isSwitchingModel}
						isSwitchingThinking={isSwitchingThinking}
						errorMessage={displayError}
						onOpenNodeActions={() => setNodeActionsOpen(true)}
						onAttachRequest={openAttachConfirmation}
						onSend={handleSend}
						onStop={handleStop}
						onDetach={handleDetach}
						onModelChange={handleModelChange}
						onThinkingLevelChange={handleThinkingLevelChange}
					/>
				</main>
			</div>

			{projectEntryOpen ? (
				<ProjectEntrySheet
					deviceLabel={deviceLabel}
					mode={projectEntryMode}
					initialRuntimeId={
						selectedSession?.harness.id ?? state.projects[0]?.runtimes[0]?.runtimeId ?? sessions[0]?.harness.id
					}
					projects={state.projects}
					onClose={() => setProjectEntryOpen(false)}
					onResolved={handleProjectLaunch}
				/>
			) : null}

			{nodeActionsOpen ? (
				<NodeActionsSheet
					onClose={() => setNodeActionsOpen(false)}
					onRestart={handleRestartNode}
					isRestarting={isRestarting}
					errorMessage={displayError}
				/>
			) : null}

			{attachDialogOpen ? (
				<AttachConfirmationSheet
					session={selectedSession}
					isAttaching={isAttaching}
					errorMessage={displayError}
					onClose={() => setAttachDialogOpen(false)}
					onConfirm={() => void handleAttach(true)}
				/>
			) : null}
		</div>
	);
}
