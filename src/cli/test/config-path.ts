/**
 * `--config` must name a file inside `--dir`. Its `dev.url`, `logging.dir` and `app.id` all flow
 * into the run, so a path outside the project would let one project's config drive another
 * project's launch, and the evidence directory would then describe neither.
 */

import { isAbsolute, relative, resolve } from "node:path";

/** The resolved path of a config that escapes `projectDir`, or `undefined` when it is inside. */
export function configOutsideDir(
	projectDir: string,
	configPath: string | undefined,
): string | undefined {
	if (configPath === undefined) return undefined;
	const target = resolve(projectDir, configPath);
	const rel = relative(projectDir, target);
	if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) return undefined;
	return target;
}
