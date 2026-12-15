import type { FsPort } from "../drop/materialise";

/** A path already absent is the state the cleanup wants, not a build failure. */
function isNotFound(error: unknown): boolean {
	return (error as { code?: string } | undefined)?.code === "not-found";
}

export async function retryCleanup(work: string, fs: FsPort): Promise<void> {
	const appDir = `${work}/app`;
	const targets = [`${appDir}/dist`, `${appDir}/target`, `${appDir}/src-tauri/target`, appDir];
	for (const t of targets) {
		if (!fs.remove) continue;
		// A recursive mkdir is a no-op on an existing path. Creating an absent one first keeps
		// the bridge from logging a not-found warn for a removal that was always optional.
		await fs.mkdir(t);
		try {
			await fs.remove(t, true);
		} catch (error) {
			// A missing target is already clean; every other refusal must reach the build.
			if (!isNotFound(error)) throw error;
		}
	}
}
