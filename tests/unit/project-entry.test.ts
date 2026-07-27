import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	createProjectDirectory,
	listWorkspaceDirectories,
	normalizeProjectName,
	resolveCreateProjectPath,
	resolveExistingProjectPath,
	resolveWorkspaceBrowse,
} from "../../apps/node/src/project-entry.ts";

const cleanup: string[] = [];

afterEach(async () => {
	while (cleanup.length > 0) {
		const path = cleanup.pop();
		if (path) {
			await rm(path, { recursive: true, force: true });
		}
	}
});

describe("project entry path helpers", () => {
	it("lists workspace browse state and child directories in name order", async () => {
		const workspaceDir = await mkdtemp(join(tmpdir(), "pi-lan-workspace-"));
		cleanup.push(workspaceDir);
		await mkdir(join(workspaceDir, "mobile-app"));
		await mkdir(join(workspaceDir, "api-server"));

		const browseState = await resolveWorkspaceBrowse(workspaceDir);
		const directories = await listWorkspaceDirectories(browseState.currentPath);

		expect(browseState.workspaceDir).toBe(workspaceDir);
		expect(browseState.currentPath).toBe(workspaceDir);
		expect(browseState.parentPath).toBeUndefined();
		expect(directories.map((directory) => directory.name)).toEqual(["api-server", "mobile-app"]);
	});

	it("rejects existing project paths outside workspaceDir", async () => {
		const workspaceDir = await mkdtemp(join(tmpdir(), "pi-lan-workspace-"));
		const outsideDir = await mkdtemp(join(tmpdir(), "pi-lan-outside-"));
		cleanup.push(workspaceDir, outsideDir);

		await expect(resolveExistingProjectPath(workspaceDir, outsideDir)).rejects.toThrow(
			"Project directory is outside configured workspaceDir.",
		);
	});

	it("normalizes create targets and rejects invalid project names", async () => {
		const workspaceDir = await mkdtemp(join(tmpdir(), "pi-lan-workspace-"));
		cleanup.push(workspaceDir);

		const resolved = await resolveCreateProjectPath(workspaceDir, workspaceDir, " new-app ");
		expect(resolved.projectName).toBe("new-app");
		expect(resolved.cwd).toBe(join(workspaceDir, "new-app"));

		await createProjectDirectory(resolved.cwd);
		await expect(createProjectDirectory(resolved.cwd)).rejects.toThrow(
			`Project directory already exists: ${resolved.cwd}`,
		);
		expect(() => normalizeProjectName("")).toThrow("Project name is required.");
		expect(() => normalizeProjectName("..")).toThrow("Project name must not be . or ...");
		expect(() => normalizeProjectName("folder/name")).toThrow("Project name must be a single directory name.");
	});
});
