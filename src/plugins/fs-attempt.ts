/**
 * The two filesystem-call wrappers `fs` shares, split out when `fs.ts` crossed the 200-line cap.
 *
 * A missing path is the one filesystem error worth naming as a code: a page branches on `not-found`
 * rather than reading a message. Everything else keeps its own error, because `EACCES` and `EISDIR`
 * are not "the file is gone" and reporting them as such would hide the real cause.
 */

import { CrustError } from "../bridge/errors";

/** A missing path is `not-found`; every other error is re-thrown unchanged. */
export function missing(error: unknown, path: string, command: string): never {
	const code = (error as { code?: string } | undefined)?.code;
	if (code === "ENOENT") throw new CrustError("not-found", `fs.${command}: no path at ${path}`);
	throw error;
}

/** Run one filesystem call, naming it and the path when it fails. */
export function attempt<Result>(
	command: string,
	path: string,
	run: Promise<Result>,
): Promise<Result> {
	return run.catch((error: unknown) => missing(error, path, command));
}
