import type {
	CommandResultPayload,
	ProjectLaunchResponse,
	PromptMode,
	SessionHelpers,
	SessionRecord,
	ThinkingLevel,
} from "@pi-lan-hub/protocol";
import { type AppState, applySessionSnapshot } from "@pi-lan-hub/shared/browser";
import { useCallback, useState } from "react";
import { type UiActionResult, actionError, apiFetch, okActionResult } from "../api.ts";

interface UseSessionActionsParams {
	selectedSession: SessionRecord | null;
	isDesktop: boolean;
	setState: (updater: (current: AppState) => AppState) => void;
	setSelectedSessionId: (id: string | null) => void;
	setComposerOpen: (open: boolean) => void;
	setAttachDialogOpen: (open: boolean) => void;
	setNodeActionsOpen: (open: boolean) => void;
	setProjectEntryOpen: (open: boolean) => void;
}

/**
 * Owns the async command surface (attach / detach / send / stop / model /
 * thinking / restart / project launch), their busy flags, the per-session
 * helper cache, and the shared action-error string. UI-side side-effects
 * (closing sheets, switching the selected session) are delegated back to App
 * through the stable setters passed in.
 */
export function useSessionActions({
	selectedSession,
	isDesktop,
	setState,
	setSelectedSessionId,
	setComposerOpen,
	setAttachDialogOpen,
	setNodeActionsOpen,
	setProjectEntryOpen,
}: UseSessionActionsParams) {
	const [helpersBySessionId, setHelpersBySessionId] = useState<Record<string, SessionHelpers>>({});
	const [actionErrorMessage, setActionErrorMessage] = useState<string>();
	const [isSending, setIsSending] = useState(false);
	const [isAttaching, setIsAttaching] = useState(false);
	const [isDetaching, setIsDetaching] = useState(false);
	const [isStopping, setIsStopping] = useState(false);
	const [isSwitchingModel, setIsSwitchingModel] = useState(false);
	const [isSwitchingThinking, setIsSwitchingThinking] = useState(false);
	const [isRestarting, setIsRestarting] = useState(false);

	const refreshHelpers = useCallback(async (sessionId: string) => {
		const nextHelpers = await apiFetch<SessionHelpers>(`/api/sessions/${encodeURIComponent(sessionId)}/helpers`);
		setHelpersBySessionId((current) => ({ ...current, [sessionId]: nextHelpers }));
	}, []);

	const attach = useCallback(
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
				await refreshHelpers(selectedSession.sessionInstanceId);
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
		[refreshHelpers, selectedSession, setAttachDialogOpen, setComposerOpen],
	);

	const detach = useCallback(async (): Promise<UiActionResult> => {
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
			await refreshHelpers(selectedSession.sessionInstanceId);
			setComposerOpen(false);
			return okActionResult;
		} catch (error) {
			const result = actionError(error);
			setActionErrorMessage(result.error);
			return result;
		} finally {
			setIsDetaching(false);
		}
	}, [refreshHelpers, selectedSession, setComposerOpen]);

	const send = useCallback(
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
		[isDesktop, selectedSession, setComposerOpen, setSelectedSessionId],
	);

	const stop = useCallback(async (): Promise<UiActionResult> => {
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

	const changeModel = useCallback(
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
				await refreshHelpers(selectedSession.sessionInstanceId);
				return okActionResult;
			} catch (error) {
				const result = actionError(error);
				setActionErrorMessage(result.error);
				return result;
			} finally {
				setIsSwitchingModel(false);
			}
		},
		[refreshHelpers, selectedSession],
	);

	const changeThinkingLevel = useCallback(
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

	const restartNode = useCallback(async (): Promise<UiActionResult> => {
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
	}, [setNodeActionsOpen]);

	const launchProject = useCallback(
		(result: ProjectLaunchResponse) => {
			setState((current) => applySessionSnapshot(current, result.session, result.timeline));
			setHelpersBySessionId((current) => ({
				...current,
				[result.session.sessionInstanceId]: result.helpers,
			}));
			setSelectedSessionId(result.session.sessionInstanceId);
			setActionErrorMessage(undefined);
			setProjectEntryOpen(false);
		},
		[setState, setProjectEntryOpen, setSelectedSessionId],
	);

	return {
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
		refreshHelpers,
		attach,
		detach,
		send,
		stop,
		changeModel,
		changeThinkingLevel,
		restartNode,
		launchProject,
	};
}
