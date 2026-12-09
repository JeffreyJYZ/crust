/**
 * A launch that exited 0 but wrote no sample at the path its launch env named.
 * `measureArm` reads that exact path, so a missing file there is a named
 * refusal, never a raw ENOENT from the read: without a name the driver cannot
 * tell a fixture that never reached its write from a name mismatch between
 * the path baked into the env and the file actually written. Candidates
 * written during the same launch under a different stamp are detected by
 * their fresh mtime and named, stale samples from earlier runs excluded.
 */
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** The launch produced no sample where its env said it would. */
export class NoSampleError extends Error {
	readonly expectedLabel: string;
	readonly expectedPath: string;
	readonly wrongStampPaths: readonly string[];

	constructor(args: {
		arm: string;
		round: number | string;
		expectedLabel: string;
		expectedPath: string;
		wrongStampPaths: readonly string[];
	}) {
		const wrong =
			args.wrongStampPaths.length === 0
				? ""
				: `; detected sample(s) written during this launch under a different stamp: ${args.wrongStampPaths.join(", ")}`;
		super(
			`${args.arm} run ${args.round} produced no sample: the launch exited 0 but ` +
				`wrote nothing at ${args.expectedPath} (expected ${args.expectedLabel}.json)` +
				wrong,
		);
		this.name = "NoSampleError";
		this.expectedLabel = args.expectedLabel;
		this.expectedPath = args.expectedPath;
		this.wrongStampPaths = args.wrongStampPaths;
	}
}

/**
 * Samples in `dir` for this arm and round other than the expected label,
 * written since `startedAtMs`. The mtime floor is what separates a file this
 * launch wrote under the wrong stamp from a stale sample an earlier run kept.
 */
export function wrongStampPathsIn(
	dir: string,
	arm: string,
	round: number | string,
	expectedLabel: string,
	startedAtMs: number,
): string[] {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}
	const prefix = `startup-budget-${arm}-`;
	const suffix = `-${round}.json`;
	const expected = `${expectedLabel}.json`;
	return names
		.filter((name) => name.startsWith(prefix) && name.endsWith(suffix) && name !== expected)
		.map((name) => join(dir, name))
		.filter((path) => {
			try {
				return statSync(path).mtimeMs >= startedAtMs;
			} catch {
				return false;
			}
		});
}
