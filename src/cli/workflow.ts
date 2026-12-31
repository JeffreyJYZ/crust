import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { readAsset } from "./assets.ts";
import { fail, line, type CliOptions } from "./util.ts";

const RELATIVE = ".github/workflows/release.yml";

/** Write the shared release workflow into `target`, creating parents. Refuses to overwrite. */
export async function writeWorkflow(
	target: string,
): Promise<{ relative: string; created: boolean; error?: string }> {
	const out = join(target, ".github", "workflows", "release.yml");
	const exists = await Bun.file(out).exists();
	if (exists) {
		return { relative: RELATIVE, created: false, error: `${RELATIVE} already exists` };
	}
	const bytes = await readAsset("templates/workflows/release.yml");
	if (bytes === undefined) {
		return { relative: RELATIVE, created: false, error: "missing workflow asset" };
	}
	await mkdir(dirname(out), { recursive: true });
	await Bun.write(out, bytes);
	return { relative: RELATIVE, created: true };
}

/** `crust workflow [dir]`: add the release workflow to an existing app. */
export async function workflow(options: CliOptions): Promise<number> {
	const target = resolve(options.dir);
	const { stat } = await import("node:fs/promises");
	const dirInfo = await stat(target).catch(() => undefined);
	if (dirInfo === undefined || !dirInfo.isDirectory()) {
		return fail("workflow", `${target} is not a directory`);
	}
	const result = await writeWorkflow(target);
	if (result.error !== undefined) {
		return fail("workflow", result.error);
	}
	console.log(`crust workflow, ${target}`);
	line("created", result.relative);
	return 0;
}
