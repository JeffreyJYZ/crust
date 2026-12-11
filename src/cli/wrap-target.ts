/**
 * Where a `crust wrap` scaffold lands.
 *
 * The rule has one awkward corner. `crust wrap` names the app after the host, so the obvious target
 * is `<dir>/<host>`, and running it inside an empty project folder then produces
 * `project/neal.fun/package.json`, a folder inside a folder. A person who made the folder already
 * meant it to be the app, so an empty current directory becomes the target itself.
 *
 * Everything else keeps its old target: an explicit `--dir` or `--name` always wins, and a current
 * directory that already holds anything gets the `<host>` subdirectory, because scaffolding over a
 * real folder's files is the refusal `requireEmpty` exists to make.
 */

import { join, resolve } from "node:path";

/** The inputs the target rule reads, all of them plain values so the rule is testable. */
export interface WrapTargetInput {
	/** `--dir`, already defaulted to the current directory. */
	dir: string;
	/** `--dir` was passed, which makes it explicit even when it names the current directory. */
	dirGiven: boolean;
	/** `--name`, when it was passed. A blank name still counts as passed and falls back to the host. */
	name?: string;
	/** The page's host, the fallback directory name. */
	host: string;
	/** The current directory, `resolve(".")`. */
	cwd: string;
	/** Whether `cwd` holds nothing a scaffold would collide with. */
	cwdEmpty: boolean;
}

/**
 * The directory the scaffold is written into. `--dir` and `--name` win in that order of precedence:
 * either flag means the old `<dir>/<name or host>`, and only a bare `crust wrap <url>` in an empty
 * directory lands in the directory itself.
 */
export function wrapTarget(input: WrapTargetInput): string {
	const named = input.name?.trim();
	if (input.dirGiven || input.name !== undefined) return resolve(input.dir, named || input.host);
	const here = resolve(input.cwd);
	return input.cwdEmpty ? here : join(here, input.host);
}
