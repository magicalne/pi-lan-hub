import type { CommandResultPayload, PromptMode, SessionHelpers, ThinkingLevel } from "@pi-lan-hub/protocol";
import {
	abbreviatePath,
	capabilitiesToLabels,
	isArchivedSession,
	selectSessionTabs,
	sessionPrimaryStatus,
	truncateLabel,
} from "@pi-lan-hub/shared/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type UiActionResult, actionError, apiFetch, okActionResult } from "./api.ts";
import { MessageCard } from "./components/MessageCard.tsx";
import { NodeActionsSheet } from "./components/NodeActionsSheet.tsx";
import { PromptSheet } from "./components/PromptSheet.tsx";
import { SessionTab } from "./components/SessionTab.tsx";
import { StatusBar } from "./components/StatusBar.tsx";
import { statusClass } from "./format.ts";
import { useBrowserConnection } from "./useBrowserConnection.ts";

export function App() {
	const { state, serverStatus, connectionError } = useBrowserConnection();
	const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
	const [helpersBySessionId, setHelpersBySessionId] = useState<Record<string, SessionHelpers>>({});
	const [actionErrorMessage, setActionErrorMessage] = useState<string>();
	const [isSending, setIsSending] = useState(false);
	const [isAttaching, setIsAttaching] = useState(false);
	const [isDetaching, setIsDetaching] = useState(false);
	const [isStopping, setIsStopping] = useState(false);
	const [isSwitchingModel, setIsSwitchingModel] = useState(false);
	const [isSwitchingThinking, setIsSwitchingThinking] = useState(false);
	const [isRestarting, setIsRestarting] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(() => window.innerWidth >= 900);
	const [isDesktop, setIsDesktop] = useState(() => window.innerWidth >= 900);
	const [composerOpen, setComposerOpen] = useState(false);
	const [attachDialogOpen, setAttachDialogOpen] = useState(false);
	const [nodeActionsOpen, setNodeActionsOpen] = useState(false);
	const [sessionFilter, setSessionFilter] = useState("");
	const chatScrollRef = useRef<HTMLDivElement>(null);
	const stickToBottomRef = useRef(true);
	const [showScrollFab, setShowScrollFab] = useState(false);
	const [newMessageCount, setNewMessageCount] = useState(0);

	const sessions = useMemo(() => selectSessionTabs(state.sessions), [state.sessions]);
	const visibleProjectCount = useMemo(() => {
		const projectKeys = new Set(
			state.sessions
				.filter((session) => !isArchivedSession(session))
				.map((session) => session.cwd || session.projectName),
		);
		return projectKeys.size;
	}, [state.sessions]);
	const visibleSessions = useMemo(() => {
		const query = sessionFilter.trim().toLowerCase();
		if (!query) return sessions;
		return sessions.filter((session) => {
			return [
				session.projectName,
				session.cwd,
				session.sessionName,
				session.model,
				session.harness.id,
				session.harness.label,
			]
				.filter(Boolean)
				.some((value) => value?.toLowerCase().includes(query));
		});
	}, [sessions, sessionFilter]);
	const selectedSession = useMemo(
		() => sessions.find((session) => session.sessionInstanceId === selectedSessionId) ?? sessions[0] ?? null,
		[sessions, selectedSessionId],
	);
	const timeline = useMemo(
		() => (selectedSession ? (state.timelines[selectedSession.sessionInstanceId] ?? []) : []),
		[selectedSession, state.timelines],
	);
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
	const lastTimelineSignature = `${timeline.length}:${timeline.at(-1)?.id ?? ""}:${timeline.at(-1)?.text ?? ""}`;
	const displayError = actionErrorMessage ?? connectionError;
	const canRestartNode = state.meta.canRestart === true;

	const refreshSelectedHelpers = useCallback(async (sessionId: string) => {
		const nextHelpers = await apiFetch<SessionHelpers>(`/api/sessions/${encodeURIComponent(sessionId)}/helpers`);
		setHelpersBySessionId((current) => ({ ...current, [sessionId]: nextHelpers }));
	}, []);

	useEffect(() => {
		const onResize = () => {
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
		setSelectedSessionId(sessions[0]!.sessionInstanceId);
	}, [selectedSessionId, sessions]);

	useEffect(() => {
		const [sessionIdFromKey] = helperRefreshKey.split(":");
		if (!sessionIdFromKey) return;
		void refreshSelectedHelpers(sessionIdFromKey).catch((error) => {
			const result = actionError(error);
			setActionErrorMessage(result.error);
		});
	}, [helperRefreshKey, refreshSelectedHelpers]);

	const scrollToBottom = useCallback(() => {
		const container = chatScrollRef.current;
		if (!container) return;
		container.scrollTop = container.scrollHeight;
	}, []);

	useEffect(() => {
		if (!selectedSessionKey) return;
		stickToBottomRef.current = true;
		setComposerOpen(false);
		setAttachDialogOpen(false);
		requestAnimationFrame(scrollToBottom);
	}, [scrollToBottom, selectedSessionKey]);

	useEffect(() => {
		if (!selectedSessionKey || !stickToBottomRef.current || !lastTimelineSignature) return;
		requestAnimationFrame(scrollToBottom);
	}, [lastTimelineSignature, scrollToBottom, selectedSessionKey]);

	useEffect(() => {
		void lastTimelineSignature;
		if (stickToBottomRef.current) {
			setShowScrollFab(false);
			setNewMessageCount(0);
		} else {
			setShowScrollFab(true);
			setNewMessageCount((current) => current + 1);
		}
	}, [lastTimelineSignature]);

	useEffect(() => {
		void selectedSessionKey;
		setShowScrollFab(false);
		setNewMessageCount(0);
	}, [selectedSessionKey]);

	const handleAttach = useCallback(
		async (openComposerAfter = false): Promise<UiActionResult> => {
			if (!selectedSession) {
				return { ok: false, error: "No session selected." };
			}
			setActionErrorMessage(undefined);
			setIsAttaching(true);
			try {
				const result = await apiFetch<CommandResultPayload>(
					`/api/sessions/${encodeURIComponent(selectedSession.sessionInstanceId)}/attach`,
					{
						method: "POST",
						body: JSON.stringify({ confirmTakeover: true }),
					},
				);
				if (!result.success) {
					throw new Error(result.error ?? "Attach failed.");
				}
				await refreshSelectedHelpers(selectedSession.sessionInstanceId);
				setAttachDialogOpen(false);
				if (openComposerAfter) {
					setComposerOpen(true);
				}
				return okActionResult;
			} catch (error) {
				const result = actionError(error);
				setActionErrorMessage(result.error);
				return result;
			} finally {
				setIsAttaching(false);
			}
		},
		[refreshSelectedHelpers, selectedSession],
	);

	const handleDetach = useCallback(async (): Promise<UiActionResult> => {
		if (!selectedSession) {
			return { ok: false, error: "No session selected." };
		}
		setActionErrorMessage(undefined);
		setIsDetaching(true);
		try {
			const result = await apiFetch<CommandResultPayload>(
				`/api/sessions/${encodeURIComponent(selectedSession.sessionInstanceId)}/detach`,
				{ method: "POST" },
			);
			if (!result.success) {
				throw new Error(result.error ?? "Detach failed.");
			}
			await refreshSelectedHelpers(selectedSession.sessionInstanceId);
			setComposerOpen(false);
			return okActionResult;
		} catch (error) {
			const result = actionError(error);
			setActionErrorMessage(result.error);
			return result;
		} finally {
			setIsDetaching(false);
		}
	}, [refreshSelectedHelpers, selectedSession]);

	const handleSend = useCallback(
		async (text: string, promptMode: PromptMode): Promise<UiActionResult> => {
			if (!selectedSession) {
				return { ok: false, error: "No session selected." };
			}
			if (!text.trim()) {
				return { ok: false, error: "Prompt text is required." };
			}
			setActionErrorMessage(undefined);
			setIsSending(true);
			try {
				const result = await apiFetch<CommandResultPayload>(
					`/api/sessions/${encodeURIComponent(selectedSession.sessionInstanceId)}/prompt`,
					{
						method: "POST",
						body: JSON.stringify({ text, mode: promptMode }),
					},
				);
				if (!result.success) {
					throw new Error(result.error ?? "Prompt failed.");
				}
				if (result.sessionInstanceId && result.sessionInstanceId !== selectedSession.sessionInstanceId) {
					setSelectedSessionId(result.sessionInstanceId);
				}
				if (!isDesktop) {
					setComposerOpen(false);
				}
				return okActionResult;
			} catch (error) {
				const result = actionError(error);
				setActionErrorMessage(result.error);
				return result;
			} finally {
				setIsSending(false);
			}
		},
		[isDesktop, selectedSession],
	);

	const handleStop = useCallback(async (): Promise<UiActionResult> => {
		if (!selectedSession) {
			return { ok: false, error: "No session selected." };
		}
		setActionErrorMessage(undefined);
		setIsStopping(true);
		try {
			const result = await apiFetch<CommandResultPayload>(
				`/api/sessions/${encodeURIComponent(selectedSession.sessionInstanceId)}/abort`,
				{ method: "POST" },
			);
			if (!result.success) {
				throw new Error(result.error ?? "Stop failed.");
			}
			return okActionResult;
		} catch (error) {
			const result = actionError(error);
			setActionErrorMessage(result.error);
			return result;
		} finally {
			setIsStopping(false);
		}
	}, [selectedSession]);

	const handleModelChange = useCallback(
		async (provider: string, modelId: string): Promise<UiActionResult> => {
			if (!selectedSession) {
				return { ok: false, error: "No session selected." };
			}
			setActionErrorMessage(undefined);
			setIsSwitchingModel(true);
			try {
				const result = await apiFetch<CommandResultPayload>(
					`/api/sessions/${encodeURIComponent(selectedSession.sessionInstanceId)}/model`,
					{
						method: "POST",
						body: JSON.stringify({ provider, modelId }),
					},
				);
				if (!result.success) {
					throw new Error(result.error ?? "Model switch failed.");
				}
				await refreshSelectedHelpers(selectedSession.sessionInstanceId);
				return okActionResult;
			} catch (error) {
				const result = actionError(error);
				setActionErrorMessage(result.error);
				return result;
			} finally {
				setIsSwitchingModel(false);
			}
		},
		[refreshSelectedHelpers, selectedSession],
	);

	const handleThinkingLevelChange = useCallback(
		async (level: ThinkingLevel): Promise<UiActionResult> => {
			if (!selectedSession) {
				return { ok: false, error: "No session selected." };
			}
			setActionErrorMessage(undefined);
			setIsSwitchingThinking(true);
			try {
				const result = await apiFetch<CommandResultPayload>(
					`/api/sessions/${encodeURIComponent(selectedSession.sessionInstanceId)}/thinking`,
					{
						method: "POST",
						body: JSON.stringify({ level }),
					},
				);
				if (!result.success) {
					throw new Error(result.error ?? "Thinking-level change failed.");
				}
				return okActionResult;
			} catch (error) {
				const result = actionError(error);
				setActionErrorMessage(result.error);
				return result;
			} finally {
				setIsSwitchingThinking(false);
			}
		},
		[selectedSession],
	);

	const handleRestartNode = useCallback(async (): Promise<UiActionResult> => {
		setActionErrorMessage(undefined);
		setIsRestarting(true);
		try {
			await apiFetch<{ ok: true; restarting: true }>("/api/node/restart", {
				method: "POST",
				body: JSON.stringify({ confirmRestart: true }),
			});
			setNodeActionsOpen(false);
			return okActionResult;
		} catch (error) {
			const result = actionError(error);
			setActionErrorMessage(result.error);
			return result;
		} finally {
			setIsRestarting(false);
		}
	}, []);

	const openPromptSheet = useCallback(() => {
		if (!selectedSession) return;
		setActionErrorMessage(undefined);
		if (selectedSession.controlState !== "attached") {
			setAttachDialogOpen(true);
			return;
		}
		setComposerOpen(true);
	}, [selectedSession]);

	const closePromptSheet = useCallback(() => {
		setComposerOpen(false);
	}, []);

	if (!selectedSession) {
		const emptyMessage = state.sessions.length
			? "No visible project tabs. Archived sessions are hidden from the drawer."
			: "No sessions found in the local harness session folders.";
		return (
			<div className="app-shell empty-shell">
				<header className="app-header">
					<div className="topbar-copy">
						<div className="app-kicker">π node</div>
						<h1>No session</h1>
						<div className="header-meta">{deviceLabel}</div>
					</div>
					<div className={`status-pill ${statusClass(serverStatus)}`}>{serverStatus}</div>
				</header>
				<main className="empty-view">{emptyMessage}</main>
			</div>
		);
	}

	const primaryStatus = sessionPrimaryStatus(selectedSession);
	const badges = capabilitiesToLabels(selectedSession);
	const promptButtonLabel =
		selectedSession.controlState !== "attached"
			? "Attach to prompt"
			: selectedSession.isStreaming
				? "Steer agent"
				: "+ New prompt";

	return (
		<div className={`app-shell ${composerOpen ? "sheet-open" : ""}`}>
			<header className="app-header">
				<div className="header-left">
					<button
						type="button"
						className="icon-button drawer-toggle"
						onClick={() => setDrawerOpen((current) => !current)}
						data-testid="session-drawer-toggle"
						aria-label="Open sessions"
					>
						☰
					</button>
					<div className="topbar-copy">
						<div className="app-kicker">π node · {deviceLabel}</div>
						<h1>{truncateLabel(selectedSession.projectName, 26)}</h1>
						<div className="header-meta">
							{visibleProjectCount} projects · {selectedSession.harness.label} ·{" "}
							{truncateLabel(selectedSession.sessionName ?? "session", 24)}
						</div>
					</div>
				</div>
				<div className="topbar-status">
					<div className={`status-pill ${statusClass(serverStatus)}`}>{serverStatus}</div>
					<div className={`status-pill ${statusClass(primaryStatus)}`}>{primaryStatus}</div>
					{canRestartNode ? (
						<button
							type="button"
							className="icon-button topbar-action"
							onClick={() => setNodeActionsOpen(true)}
							data-testid="node-actions-trigger"
							aria-label="Open node actions"
							title="Node actions"
						>
							↻
						</button>
					) : null}
				</div>
			</header>

			<div className="app-layout">
				<aside className={`sidebar ${drawerOpen ? "open" : ""}`} data-testid="session-tabs-sidebar">
					<div className="drawer-head">
						<div>
							<div className="sidebar-title">Sessions</div>
							<div className="sidebar-subtitle">One non-archived tab per project and harness.</div>
						</div>
						<button
							type="button"
							className="icon-button drawer-close"
							onClick={() => setDrawerOpen(false)}
							aria-label="Close sessions"
						>
							×
						</button>
					</div>
					<label className="session-search">
						<span className="sr-only">Search sessions</span>
						<input
							value={sessionFilter}
							onChange={(event) => setSessionFilter(event.target.value)}
							placeholder="Search sessions or harnesses..."
							data-testid="session-search"
						/>
					</label>
					<div className="session-list-label">Active first · recent next</div>
					<div className="session-tab-list">
						{visibleSessions.map((session) => (
							<SessionTab
								key={session.sessionInstanceId}
								session={session}
								selected={session.sessionInstanceId === selectedSession.sessionInstanceId}
								onSelect={() => {
									setSelectedSessionId(session.sessionInstanceId);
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
					<section className="conversation-strip" aria-label="Current session">
						<div className="conversation-title-block">
							<div className="conversation-title-row">
								<h2>{selectedSession.sessionName ?? selectedSession.projectName}</h2>
								<span className={`status-pill ${statusClass(primaryStatus)}`}>{primaryStatus}</span>
							</div>
							<div className="conversation-subtitle">
								{selectedSession.harness.label} · {abbreviatePath(selectedSession.cwd, 4)}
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

					<div
						className="chat-history"
						ref={chatScrollRef}
						data-testid="chat-history"
						onScroll={(event) => {
							const element = event.currentTarget;
							const pinned = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
							stickToBottomRef.current = pinned;
							if (pinned) {
								setShowScrollFab(false);
								setNewMessageCount(0);
							}
						}}
					>
						{timeline.length === 0 ? (
							<div className="empty-state">
								<div className="empty-state-title">No messages yet.</div>
								<div className="empty-state-hint">
									{selectedSession.controlState === "attached"
										? "Use + New prompt to get the agent working."
										: "Attach to send your first prompt."}
								</div>
							</div>
						) : null}
						{timeline.map((item) => (
							<MessageCard key={item.id} item={item} />
						))}
						{showScrollFab && timeline.length > 0 ? (
							<button
								type="button"
								className="scroll-fab"
								onClick={() => {
									stickToBottomRef.current = true;
									setShowScrollFab(false);
									setNewMessageCount(0);
									requestAnimationFrame(scrollToBottom);
								}}
								data-testid="scroll-to-latest"
							>
								▾ Latest{newMessageCount > 0 ? ` (${newMessageCount})` : ""}
							</button>
						) : null}
					</div>

					<section className="bottom-dock" data-testid="bottom-dock">
						{selectedSession.controlState !== "attached" ? (
							<div className="readonly-strip" data-testid="readonly-strip">
								<span aria-hidden="true">⚠</span>
								<span>Read-only — attach to send prompts.</span>
							</div>
						) : null}
						<StatusBar
							session={selectedSession}
							onExpand={canRestartNode ? () => setNodeActionsOpen(true) : undefined}
						/>
						<div className={`prompt-trigger-row ${selectedSession.isStreaming ? "busy" : ""}`}>
							<button
								type="button"
								className={`compose-pill ${
									selectedSession.controlState !== "attached"
										? "compose-readonly"
										: selectedSession.isStreaming
											? "compose-steer"
											: "compose-attached"
								}`}
								onClick={openPromptSheet}
								data-testid={selectedSession.controlState === "attached" ? "prompt-trigger" : "attach-session"}
							>
								<span className="compose-pill-icon" aria-hidden="true">
									{selectedSession.controlState !== "attached" ? "⇘" : selectedSession.isStreaming ? "∼" : "+"}
								</span>
								<span className="compose-pill-label">{promptButtonLabel}</span>
								<span className="compose-pill-trailing" aria-hidden="true">
									↑
								</span>
							</button>
							{selectedSession.controlState === "attached" && selectedSession.isStreaming ? (
								<button
									type="button"
									className="icon-button stop-icon"
									onClick={() => void handleStop()}
									disabled={isStopping}
									data-testid="composer-stop"
									aria-label="Stop agent"
									title={isStopping ? "Stopping…" : "Stop"}
								>
									⏻
								</button>
							) : null}
						</div>
						{displayError ? <div className="error-banner dock-error">{displayError}</div> : null}
					</section>
				</main>
			</div>

			{composerOpen ? (
				<PromptSheet
					session={selectedSession}
					helpers={helpers}
					onClose={closePromptSheet}
					onSend={handleSend}
					onStop={handleStop}
					onDetach={handleDetach}
					onModelChange={handleModelChange}
					onThinkingLevelChange={handleThinkingLevelChange}
					isStopping={isStopping}
					isDetaching={isDetaching}
					isSwitchingModel={isSwitchingModel}
					isSwitchingThinking={isSwitchingThinking}
					isSending={isSending}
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
				<div className="sheet-layer attach-layer" data-testid="attach-confirmation">
					<button
						type="button"
						className="sheet-backdrop"
						onClick={() => setAttachDialogOpen(false)}
						aria-label="Cancel attach"
					/>
					<section className="prompt-sheet compact-sheet" aria-label="Attach confirmation">
						<div className="sheet-handle" aria-hidden="true" />
						<div className="sheet-head">
							<div>
								<div className="sheet-kicker">{selectedSession.harness.label} · Read-only session</div>
								<h2>Attach to this session?</h2>
							</div>
							<button
								type="button"
								className="icon-button"
								onClick={() => setAttachDialogOpen(false)}
								aria-label="Close attach dialog"
							>
								×
							</button>
						</div>
						<div className="attach-copy">
							<p>
								This node will attach by spawning {selectedSession.harness.label} in RPC mode for the saved session. You
								can review history without attaching, but prompts require explicit control.
							</p>
							<p>
								If another controller is active, attaching may affect the live workflow. Confirm before sending prompts.
							</p>
						</div>
						<div className="sheet-actions">
							<button type="button" className="secondary-button" onClick={() => setAttachDialogOpen(false)}>
								Cancel
							</button>
							<button
								type="button"
								className="primary-button"
								onClick={() => void handleAttach(true)}
								disabled={isAttaching}
								data-testid="attach-confirm"
							>
								{isAttaching ? "Attaching…" : "Attach and prompt"}
							</button>
						</div>
						{displayError ? <div className="error-banner">{displayError}</div> : null}
					</section>
				</div>
			) : null}
		</div>
	);
}
