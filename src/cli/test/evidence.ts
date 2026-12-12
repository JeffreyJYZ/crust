/**
 * One evidence directory per `crust test` run, under `<project>/.crust/test/`.
 * The supervisor tees every child's streams here while they still reach the
 * terminal, copies the app log in once the runtime is dead (the log is
 * rotating per-app state, so a run's slice is only survivable as a copy), and
 * writes the manifest last. Nothing here auto-deletes a run directory: a
 * passing run's evidence is how the next failure gets compared.
 */

import { appendFile, copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The streams a run captures to files, named for the process that produced them. */
export const EVIDENCE_STREAMS = {
	appLog: "app.jsonl",
	testStdout: "test.stdout.log",
	testStderr: "test.stderr.log",
	runtimeStderr: "runtime.stderr.log",
	frontendStderr: "frontend.stderr.log",
	manifest: "manifest.json",
} as const;

export type EvidenceStreamName = keyof typeof EVIDENCE_STREAMS;

/** What one run did, in the manifest's own vocabulary. */
export interface EvidenceManifest {
	command: "test";
	startedAt: string;
	endedAt?: string;
	exitCode?: number | null;
	/** The activation policy the runtime child actually ran under. */
	activation: string;
	/** The space mode the runtime child actually ran under (`own`, or `current`). */
	space: string;
	/** The test file, as named on the command line or the default. */
	testFile: string;
	/** Process ids the supervisor started, by role. */
	pids: Record<string, number>;
	/** True when `--seconds` ended the run. */
	timedOut?: boolean;
	/** The signal that ended the run, when one did. */
	signal?: string;
	/** Pids still alive after teardown; non-empty fails the run. */
	survivors?: number[];
	/** Focus restore verdict, when a frontmost app was captured. */
	focus?: { restored: boolean; actual?: string; skipped?: string };
	/** The one-line failure reason, when the run failed before a verdict existed. */
	error?: string;
}

/** `2026-12-12_14-30-22-4182`: machine-local time plus the supervisor pid, sortable by eye. */
export function evidenceDirName(date: Date, pid: number): string {
	const pad = (value: number): string => String(value).padStart(2, "0");
	const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
	const time = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
	return `${day}_${time}-${pid}`;
}

/** One run's directory and the queued writes that fill it. */
export interface EvidenceRun {
	readonly dir: string;
	/** Append one chunk to a named stream. Writes queue, so pumped chunks keep their order. */
	append(stream: EvidenceStreamName, chunk: string | Uint8Array): Promise<void>;
	/** Copy a file into the run directory (the app log once the runtime is dead). */
	copy(stream: EvidenceStreamName, sourcePath: string): Promise<boolean>;
	/** Write `manifest.json` whole. Called last, once the verdict is known. */
	writeManifest(manifest: EvidenceManifest): Promise<void>;
	/** Settle every queued write. */
	done(): Promise<void>;
}

/** Create `<projectDir>/.crust/test/<stamp>-<pid>/` with empty stream files, so a stream a child never wrote still exists as evidence of that. */
export async function createEvidenceRun(
	projectDir: string,
	options: { now?: Date; pid?: number } = {},
): Promise<EvidenceRun> {
	const dir = join(
		projectDir,
		".crust",
		"test",
		evidenceDirName(options.now ?? new Date(), options.pid ?? process.pid),
	);
	await mkdir(dir, { recursive: true });
	for (const name of Object.values(EVIDENCE_STREAMS)) {
		if (name === EVIDENCE_STREAMS.manifest) continue;
		await writeFile(join(dir, name), "", "utf8");
	}
	let queue: Promise<unknown> = Promise.resolve();
	const enqueue = (work: () => Promise<unknown>): Promise<void> => {
		const run = queue.then(work, work);
		queue = run.catch(() => undefined);
		return run.then(() => undefined);
	};
	return {
		dir,
		append: (stream, chunk) =>
			enqueue(() => appendFile(join(dir, EVIDENCE_STREAMS[stream]), chunk)),
		copy: async (stream, sourcePath) => {
			let copied = true;
			await enqueue(async () => {
				try {
					await copyFile(sourcePath, join(dir, EVIDENCE_STREAMS[stream]));
				} catch {
					copied = false;
				}
			});
			return copied;
		},
		writeManifest: (manifest) =>
			enqueue(() =>
				writeFile(
					join(dir, EVIDENCE_STREAMS.manifest),
					`${JSON.stringify(manifest, null, 2)}\n`,
					"utf8",
				),
			),
		done: async () => {
			await queue;
		},
	};
}
