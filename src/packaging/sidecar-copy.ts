/**
 * Copy declared sidecars into a bundle beside its executable, preserving relative
 * paths and writing the manifest the runtime plugin reads. Split from `build.ts`
 * so the build pipeline stays short; re-exported there for existing callers.
 */
import { chmod, copyFile, mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { resolveSidecar, SIDECAR_MANIFEST } from "@/plugins/sidecar-locate.ts";

/** Copy each declared sidecar into the directory holding the executable, mode 0755. */
export async function copySidecars(options: {
	names: readonly string[];
	projectDir: string;
	targetDir: string;
	/**
	 * Where the manifest goes. macOS passes `Contents/Resources`: codesign treats every file in
	 * `Contents/MacOS` as nested code and refuses a JSON document there, so the manifest beside the
	 * executable failed the ad-hoc sign on every packaged build.
	 */
	manifestDir?: string;
}): Promise<void> {
	for (const name of options.names) {
		const source = resolveSidecar(options.projectDir, name);
		if (source === undefined) {
			throw new Error(
				`sidecar ${JSON.stringify(name)} is not a relative path inside the project, ` +
					"or resolves outside the project through a symlink",
			);
		}
		// The validator folds links at config time; fold again here, because a link can be
		// swapped between validation and build. Both endpoints are canonical before the copy.
		const root = await realpath(options.projectDir).catch(() => resolve(options.projectDir));
		const canonical = await realpath(source).catch(() => undefined);
		if (
			canonical !== undefined &&
			canonical !== root &&
			!canonical.startsWith(`${root}${sep}`)
		) {
			throw new Error(
				`sidecar ${JSON.stringify(name)} resolves outside the project at ${canonical}`,
			);
		}
		const info = await stat(source).catch(() => undefined);
		if (!info?.isFile()) {
			throw new Error(`sidecar ${JSON.stringify(name)} does not exist at ${source}`);
		}
		const target = resolve(options.targetDir, ...name.split(/[\\/]/));
		await mkdir(dirname(target), { recursive: true });
		await copyFile(source, target);
		await chmod(target, 0o755);
	}
	// The runtime plugin reads this manifest to learn which names were declared, so a
	// page-spawned name that was not copied (or a stale name) is refused by name.
	const manifestDir = options.manifestDir ?? options.targetDir;
	await mkdir(manifestDir, { recursive: true });
	await writeFile(join(manifestDir, SIDECAR_MANIFEST), JSON.stringify(options.names), "utf8");
}
