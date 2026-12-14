import type { FsPort } from "../drop/materialise";

export async function retryCleanup(work: string, fs: FsPort): Promise<void> {
	const appDir = `${work}/app`;
	const targets = [`${appDir}/dist`, `${appDir}/target`, `${appDir}/src-tauri/target`, appDir];
	for (const t of targets) {
		if (fs.remove) await fs.remove(t, true).catch(() => {});
	}
}