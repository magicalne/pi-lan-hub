import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureCompiledLauncherNatives } from "../../apps/node/src/launcher.ts";
import { makeTempDir, removeTempDir } from "../helpers.ts";

describe("compiled launcher native staging", () => {
	it("copies current-platform pi_natives addons into the versioned cache", async () => {
		const repoRoot = await makeTempDir("pi-lan-launcher-");
		const packageDir = join(repoRoot, "node_modules", "@oh-my-pi", "pi-coding-agent");
		const nativesPackageDir = join(repoRoot, "node_modules", "@oh-my-pi", "pi-natives");
		const nativeDir = join(nativesPackageDir, "native");
		const xdgDataHome = join(repoRoot, "xdg-data");
		const version = "9.9.9-test";
		const addonPrefix = `pi_natives.${process.platform}-${process.arch}`;
		const matchingAddons = [`${addonPrefix}.node`, `${addonPrefix}-baseline.node`];
		const previousXdgDataHome = process.env.XDG_DATA_HOME;
		try {
			await mkdir(packageDir, { recursive: true });
			await mkdir(nativeDir, { recursive: true });
			await mkdir(join(xdgDataHome, "omp"), { recursive: true });
			await writeFile(join(nativesPackageDir, "package.json"), JSON.stringify({ version }), "utf8");
			for (const [index, addonFile] of matchingAddons.entries()) {
				await writeFile(join(nativeDir, addonFile), `addon-${index}`, "utf8");
			}
			await writeFile(join(nativeDir, `pi_natives.${process.platform}-other.node`), "skip", "utf8");

			process.env.XDG_DATA_HOME = xdgDataHome;
			ensureCompiledLauncherNatives(repoRoot, packageDir, "file:///$bunfs/root/pi-lan-hub-launcher");

			for (const [index, addonFile] of matchingAddons.entries()) {
				const stagedPath = join(xdgDataHome, "omp", "natives", version, addonFile);
				expect(await readFile(stagedPath, "utf8")).toBe(`addon-${index}`);
			}
		} finally {
			process.env.XDG_DATA_HOME = previousXdgDataHome;
			await removeTempDir(repoRoot);
		}
	});
});
