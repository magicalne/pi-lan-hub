import { constants } from "node:fs";
import { access, mkdir, readdir, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { BadRequestError, ConflictError, NotFoundError } from "./errors.ts";

export type WorkspaceDirectoryEntry = {
	name: string;
	path: string;
};

export type WorkspaceBrowseState = {
	workspaceDir: string;
	currentPath: string;
	parentPath?: string;
};

type ResolvedDirectory = {
	path: string;
	realPath: string;
};

function isWithinWorkspace(workspaceDir: string, candidatePath: string): boolean {
	const nextRelative = relative(workspaceDir, candidatePath);
	return nextRelative === "" || (!nextRelative.startsWith("..") && !isAbsolute(nextRelative));
}

async function resolveDirectory(path: string, label: string): Promise<ResolvedDirectory> {
	const requestedPath = resolve(path);
	let resolvedRealPath: string;
	try {
		resolvedRealPath = await realpath(requestedPath);
	} catch {
		throw new NotFoundError(`${label} is unavailable: ${requestedPath}`);
	}
	const info = await stat(resolvedRealPath).catch(() => {
		throw new NotFoundError(`${label} is unavailable: ${resolvedRealPath}`);
	});
	if (!info.isDirectory()) {
		throw new BadRequestError(`${label} is not a directory: ${requestedPath}`);
	}
	return {
		path: requestedPath,
		realPath: resolvedRealPath,
	};
}

export async function resolveWorkspaceRoot(workspaceDir: string): Promise<string> {
	return (await resolveDirectory(workspaceDir, "Workspace directory")).path;
}

export async function resolveWorkspaceBrowse(
	workspaceDir: string,
	requestedPath?: string,
): Promise<WorkspaceBrowseState> {
	const rootPath = await resolveDirectory(workspaceDir, "Workspace directory");
	const currentPath = requestedPath ? await resolveDirectory(requestedPath, "Requested directory") : rootPath;
	if (!isWithinWorkspace(rootPath.realPath, currentPath.realPath)) {
		throw new BadRequestError("Requested path is outside configured workspaceDir.");
	}
	const parentPath = currentPath.path === rootPath.path ? undefined : dirname(currentPath.path);
	return {
		workspaceDir: rootPath.path,
		currentPath: currentPath.path,
		parentPath: parentPath && isWithinWorkspace(rootPath.path, parentPath) ? parentPath : undefined,
	};
}

export async function listWorkspaceDirectories(currentPath: string): Promise<WorkspaceDirectoryEntry[]> {
	const entries = await readdir(currentPath, { withFileTypes: true });
	return entries
		.filter((entry) => entry.isDirectory())
		.map((entry) => ({
			name: entry.name,
			path: join(currentPath, entry.name),
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

export async function resolveExistingProjectPath(
	workspaceDir: string,
	cwd: string,
): Promise<{ workspaceDir: string; cwd: string }> {
	const rootPath = await resolveDirectory(workspaceDir, "Workspace directory");
	const resolvedCwd = await resolveDirectory(cwd, "Project directory");
	if (!isWithinWorkspace(rootPath.realPath, resolvedCwd.realPath)) {
		throw new BadRequestError("Project directory is outside configured workspaceDir.");
	}
	return {
		workspaceDir: rootPath.path,
		cwd: resolvedCwd.path,
	};
}

export function normalizeProjectName(projectName: string): string {
	const normalized = projectName.trim();
	if (!normalized) {
		throw new BadRequestError("Project name is required.");
	}
	if (normalized === "." || normalized === "..") {
		throw new BadRequestError("Project name must not be . or ...");
	}
	if (normalized.includes("/") || normalized.includes("\\")) {
		throw new BadRequestError("Project name must be a single directory name.");
	}
	return normalized;
}

export async function resolveCreateProjectPath(
	workspaceDir: string,
	parentPath: string,
	projectName: string,
): Promise<{ workspaceDir: string; parentPath: string; cwd: string; projectName: string }> {
	const rootPath = await resolveDirectory(workspaceDir, "Workspace directory");
	const resolvedParentPath = await resolveDirectory(parentPath, "Parent directory");
	if (!isWithinWorkspace(rootPath.realPath, resolvedParentPath.realPath)) {
		throw new BadRequestError("Parent directory is outside configured workspaceDir.");
	}
	try {
		await access(resolvedParentPath.path, constants.W_OK);
	} catch {
		throw new ConflictError(`Parent directory is not writable: ${resolvedParentPath.path}`);
	}
	const normalizedProjectName = normalizeProjectName(projectName);
	const cwd = join(resolvedParentPath.path, normalizedProjectName);
	if (!isWithinWorkspace(rootPath.path, cwd)) {
		throw new BadRequestError("Project directory is outside configured workspaceDir.");
	}
	return {
		workspaceDir: rootPath.path,
		parentPath: resolvedParentPath.path,
		cwd,
		projectName: normalizedProjectName,
	};
}

export async function createProjectDirectory(cwd: string): Promise<void> {
	try {
		await mkdir(cwd);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "EEXIST") {
			throw new ConflictError(`Project directory already exists: ${cwd}`);
		}
		if (code === "ENOENT") {
			throw new NotFoundError(`Parent directory is unavailable: ${dirname(cwd)}`);
		}
		if (code === "EACCES" || code === "EPERM") {
			throw new ConflictError(`Project directory could not be created: ${cwd}`);
		}
		throw error;
	}
}

export function pathIsWithinWorkspace(workspaceDir: string, candidatePath: string): boolean {
	return isWithinWorkspace(resolve(workspaceDir), resolve(candidatePath));
}
