import type {
	ProjectBrowseResponse,
	ProjectEntryResponse,
	ProjectLaunchResponse,
	ProjectSummary,
} from "@pi-lan-hub/protocol";
import { useCallback, useEffect, useMemo, useState } from "react";
import { actionError, apiFetch } from "../api.ts";
import { relativeTime } from "../format.ts";

export type ProjectEntryMode = "existing" | "create";

interface ProjectEntrySheetProps {
	deviceLabel: string;
	mode: ProjectEntryMode;
	initialRuntimeId?: string;
	projects: ProjectSummary[];
	onClose: () => void;
	onResolved: (result: ProjectLaunchResponse) => void;
}

export function ProjectEntrySheet({
	deviceLabel,
	mode,
	initialRuntimeId,
	projects,
	onClose,
	onResolved,
}: ProjectEntrySheetProps) {
	const [currentMode, setCurrentMode] = useState<ProjectEntryMode>(mode);
	const [entry, setEntry] = useState<ProjectEntryResponse | null>(null);
	const [browse, setBrowse] = useState<ProjectBrowseResponse | null>(null);
	const [selectedRuntimeId, setSelectedRuntimeId] = useState(initialRuntimeId ?? "");
	const [projectName, setProjectName] = useState("");
	const [errorMessage, setErrorMessage] = useState<string>();
	const [isLoading, setIsLoading] = useState(true);
	const [isBrowsing, setIsBrowsing] = useState(false);
	const [isSubmitting, setIsSubmitting] = useState(false);

	const currentPath = browse?.currentPath ?? entry?.workspaceDir ?? "";
	const selectedRuntime = entry?.runtimes.find((runtime) => runtime.id === selectedRuntimeId) ?? entry?.runtimes[0];
	const visibleRuntimeByKey = useMemo(() => {
		return new Map(
			projects.flatMap((project) =>
				project.runtimes.map((runtime) => [`${runtime.runtimeId}::${project.cwd}`, runtime] as const),
			),
		);
	}, [projects]);
	const recentProjects = entry?.recentProjects ?? [];
	const previewPath = currentPath && projectName.trim() ? `${currentPath}/${projectName.trim()}` : currentPath;
	const isBusy = isLoading || isBrowsing || isSubmitting;

	const loadBrowse = useCallback(async (path?: string) => {
		setIsBrowsing(true);
		try {
			const nextBrowse = await apiFetch<ProjectBrowseResponse>(
				path ? `/api/projects/browse?path=${encodeURIComponent(path)}` : "/api/projects/browse",
			);
			setBrowse(nextBrowse);
			setErrorMessage(undefined);
		} catch (error) {
			setErrorMessage(actionError(error).error);
		} finally {
			setIsBrowsing(false);
		}
	}, []);

	useEffect(() => {
		setCurrentMode(mode);
	}, [mode]);

	useEffect(() => {
		let cancelled = false;
		setIsLoading(true);
		void (async () => {
			try {
				const nextEntry = await apiFetch<ProjectEntryResponse>("/api/projects/entry");
				if (cancelled) return;
				setEntry(nextEntry);
				const nextRuntimeId = nextEntry.runtimes.some((runtime) => runtime.id === initialRuntimeId)
					? (initialRuntimeId ?? nextEntry.runtimes[0]?.id ?? "")
					: (nextEntry.runtimes[0]?.id ?? "");
				setSelectedRuntimeId(nextRuntimeId);
				const nextBrowse = await apiFetch<ProjectBrowseResponse>("/api/projects/browse");
				if (cancelled) return;
				setBrowse(nextBrowse);
				setErrorMessage(undefined);
			} catch (error) {
				if (cancelled) return;
				setErrorMessage(actionError(error).error);
			} finally {
				if (!cancelled) {
					setIsLoading(false);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [initialRuntimeId]);

	const openProject = useCallback(
		async (cwd: string, runtimeId = selectedRuntime?.id) => {
			if (!runtimeId) return;
			setIsSubmitting(true);
			try {
				const result = await apiFetch<ProjectLaunchResponse>("/api/projects/open", {
					method: "POST",
					body: JSON.stringify({ runtimeId, cwd }),
				});
				onResolved(result);
			} catch (error) {
				setErrorMessage(actionError(error).error);
			} finally {
				setIsSubmitting(false);
			}
		},
		[onResolved, selectedRuntime],
	);

	const createProject = useCallback(async () => {
		if (!selectedRuntime || !currentPath) return;
		setIsSubmitting(true);
		try {
			const result = await apiFetch<ProjectLaunchResponse>("/api/projects/create", {
				method: "POST",
				body: JSON.stringify({
					runtimeId: selectedRuntime.id,
					parentPath: currentPath,
					projectName,
				}),
			});
			onResolved(result);
		} catch (error) {
			setErrorMessage(actionError(error).error);
		} finally {
			setIsSubmitting(false);
		}
	}, [currentPath, onResolved, projectName, selectedRuntime]);

	return (
		<div className="sheet-layer" data-testid="project-entry-sheet">
			<button type="button" className="sheet-backdrop" onClick={onClose} aria-label="Close project entry" />
			<section className="prompt-sheet project-entry-sheet" aria-label="Project entry">
				<div className="sheet-handle" aria-hidden="true" />
				<div className="sheet-head">
					<h2>{currentMode === "existing" ? "Open project" : "Create project"}</h2>
					<button type="button" className="icon-button" onClick={onClose} aria-label="Close project entry">
						×
					</button>
				</div>

				<div className="safety-card project-entry-safety">
					<span>
						Browse and create folders on {deviceLabel} only. Project entry stays inside
						<span className="project-entry-inline-path">{entry?.workspaceDir ?? "configured workspaceDir"}</span>.
					</span>
				</div>

				<div className="mode-row" role="tablist" aria-label="Project entry mode">
					<button
						type="button"
						className={currentMode === "existing" ? "mode active" : "mode"}
						onClick={() => setCurrentMode("existing")}
					>
						Existing folder
					</button>
					<button
						type="button"
						className={currentMode === "create" ? "mode active" : "mode"}
						onClick={() => setCurrentMode("create")}
					>
						New folder
					</button>
				</div>

				<div className="project-entry-section">
					<div className="section-label">Runtime</div>
					<div className="project-entry-harnesses" data-testid="project-entry-harnesses">
						{entry?.runtimes.map((runtime) => (
							<button
								key={runtime.id}
								type="button"
								className={selectedRuntimeId === runtime.id ? "mode active" : "mode"}
								onClick={() => setSelectedRuntimeId(runtime.id)}
								disabled={isBusy}
							>
								{runtime.label}
							</button>
						))}
					</div>
				</div>

				<div className="project-entry-path-card">
					<div className="section-label">{currentMode === "existing" ? "Current folder" : "Parent folder"}</div>
					<div className="project-entry-path-text" data-testid="project-entry-current-path">
						{currentPath || (isLoading ? "Loading…" : "No workspace directory")}
					</div>
					<div className="project-entry-path-actions">
						<button
							type="button"
							className="secondary-button"
							onClick={() => void loadBrowse(browse?.parentPath)}
							disabled={!browse?.parentPath || isBusy}
						>
							Up
						</button>
						{currentMode === "existing" ? (
							<button
								type="button"
								className="primary-button"
								onClick={() => void openProject(currentPath)}
								disabled={!currentPath || !selectedRuntime || isBusy}
							>
								{isSubmitting ? "Opening…" : "Use this folder"}
							</button>
						) : null}
					</div>
				</div>

				{currentMode === "existing" && recentProjects.length > 0 ? (
					<div className="project-entry-section">
						<div className="section-label">Recent projects</div>
						<div className="project-entry-list" data-testid="project-entry-recent-list">
							{recentProjects.map((project) => (
								<div key={project.cwd} className="project-entry-project-card">
									<div className="project-entry-project-summary">
										<span>{project.projectName}</span>
										<small>{project.cwd}</small>
									</div>
									<div className="project-entry-runtime-buttons">
										{project.runtimes.map((runtime) => (
											<button
												key={`${project.cwd}:${runtime.runtimeId}`}
												type="button"
												className={`helper-option project-entry-runtime-option ${selectedRuntimeId === runtime.runtimeId ? "selected" : ""}`}
												onClick={() => {
													setSelectedRuntimeId(runtime.runtimeId);
													void openProject(project.cwd, runtime.runtimeId);
												}}
												disabled={isBusy}
												aria-label={`${project.projectName} ${runtime.label} ${runtime.sessionName ?? "session"}`}
											>
												<span className="project-entry-runtime-info">
													<span className="project-entry-runtime-label">{runtime.label}</span>
													<span className="project-entry-runtime-meta">
														{[
															runtime.sessionName ?? "session",
															relativeTime(runtime.lastActivityAt),
															runtime.controlState,
														].join(" · ")}
													</span>
												</span>
												<span className="project-entry-runtime-cta">
													{runtime.controlState === "attached" ? "Continue attached" : "Continue latest"}
												</span>
											</button>
										))}
									</div>
								</div>
							))}
						</div>
					</div>
				) : null}

				<div className="project-entry-section">
					<div className="section-label">Directories</div>
					<div className="project-entry-list" data-testid="project-directory-list">
						{browse?.directories.map((directory) => {
							const existingRuntime = selectedRuntime
								? visibleRuntimeByKey.get(`${selectedRuntime.id}::${directory.path}`)
								: undefined;
							return (
								<button
									key={directory.path}
									type="button"
									className="helper-option project-entry-option"
									onClick={() => void loadBrowse(directory.path)}
									disabled={isBusy}
								>
									<div>
										<span>{directory.name}</span>
										<small>{directory.path}</small>
									</div>
									<small>{existingRuntime ? "Latest runtime available" : "Browse"}</small>
								</button>
							);
						})}
						{!browse?.directories.length && !isLoading ? (
							<div className="helper-empty">No child directories here.</div>
						) : null}
					</div>
				</div>

				{currentMode === "create" ? (
					<div className="project-entry-section">
						<div className="section-label">Project name</div>
						<label className="project-entry-name-field">
							<span className="sr-only">Project name</span>
							<input
								value={projectName}
								onChange={(event) => setProjectName(event.target.value)}
								placeholder="onboarding-portal"
								data-testid="project-name-input"
							/>
						</label>
						<div className="project-entry-preview">
							<div className="muted-small">Will create on {deviceLabel}</div>
							<div className="project-entry-path-text">{previewPath || "Choose a parent folder first."}</div>
						</div>
						<div className="project-entry-create-actions">
							<button
								type="button"
								className="primary-button"
								onClick={() => void createProject()}
								disabled={!projectName.trim() || !currentPath || !selectedRuntime || isBusy}
								data-testid="create-project-submit"
							>
								{isSubmitting ? "Creating…" : "Create folder and start"}
							</button>
						</div>
					</div>
				) : null}

				{errorMessage ? <div className="error-banner">{errorMessage}</div> : null}
			</section>
		</div>
	);
}
