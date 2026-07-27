import { existsSync } from "node:fs";
import { cp, mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

const repoRoot = process.cwd();
const releaseRoot = join(repoRoot, "dist", "release");
const launcherBinary = join(repoRoot, "apps", "node", "dist", "pi-lan-hub-launcher");
const webDistDir = join(repoRoot, "apps", "web", "dist");

async function assertPathExists(path: string, label: string) {
	if (!existsSync(path)) {
		throw new Error(`${label} is missing at ${path}. Run bun run build first.`);
	}
	await stat(path);
}

function packageTargetDir(specifier: string): string {
	return join(releaseRoot, "node_modules", ...specifier.split("/"));
}

function resolvePackageDir(specifier: string, fromDirs: string[]): string {
	let lastError: unknown;
	for (const fromDir of fromDirs) {
		try {
			return dirname(Bun.resolveSync(`${specifier}/package.json`, fromDir));
		} catch (error) {
			lastError = error;
		}
	}
	throw lastError;
}

async function copyPackage(specifier: string, fromDirs: string[]): Promise<string> {
	const packageDir = resolvePackageDir(specifier, fromDirs);
	const targetDir = packageTargetDir(specifier);
	await rm(targetDir, { recursive: true, force: true });
	await mkdir(dirname(targetDir), { recursive: true });
	await cp(packageDir, targetDir, { recursive: true, force: true });
	console.log(`Copied ${specifier} -> ${targetDir}`);
	return packageDir;
}

async function main() {
	await assertPathExists(launcherBinary, "Compiled launcher binary");
	await assertPathExists(webDistDir, "Built web assets");

	await rm(releaseRoot, { recursive: true, force: true });
	await mkdir(releaseRoot, { recursive: true });

	await cp(launcherBinary, join(releaseRoot, "pi-lan-hub-launcher"), { force: true });
	await cp(webDistDir, join(releaseRoot, "web"), { recursive: true, force: true });
	const codingAgentDir = await copyPackage("@oh-my-pi/pi-coding-agent", [repoRoot]);
	await copyPackage("@oh-my-pi/pi-natives", [repoRoot, codingAgentDir]);

	console.log(`Release layout ready at ${releaseRoot}`);
}

await main();
