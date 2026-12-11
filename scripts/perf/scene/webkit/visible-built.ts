/**
 * The visible 60 Hz run from a **bundled** app, which is the only process whose window WindowServer
 * composites. The probe binary is launched directly (never `open`, which raises Gatekeeper), the page
 * times itself and hands the row back through the bridge, and the backend writes it to
 * `CRUST_PERF_OUT` and quits.
 *
 * Guards: the exclusive lock, a 20 second cap, kill by recorded pid in a `finally`, and a frontmost
 * capture-and-restore that survives a throw, an assertion and a timeout. While the app runs, the
 * WindowServer's own list is sampled for windows stacked above the probe's window, which is the
 * direct proof of presentation an unbundled process can never give.
 */
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { snapshot } from "../../../../src/cli/perf/conditions.ts";
import { captureFrontmost, restoreFocusVerified } from "../../../harness/focus.ts";
import { waitFor } from "../../../harness/wait.ts";
import { alive, children, kill } from "../../frame/proc.ts";
import { displayBounds, ownUncovered } from "./occlusion.ts";
import { refreshHz } from "./window-shape.ts";
import { finishBundled } from "./visible-report.ts";
import {
	chooseSpot,
	LOCK,
	releaseLock,
	restoreFront,
	takeLock,
} from "./visible-lock.ts";

const root = resolve(import.meta.dir, "../../../..");
const out = resolve(root, "docs/reviews/perf/webkit-visible-60hz.json");
const CAP_MS = 20_000;
const SCRATCH = resolve(tmpdir(), "crust-visible-app");
const ROW = resolve(SCRATCH, "row.json");

function arg(name: string, fallback: string): string {
	const argv = process.argv.slice(2);
	const at = argv.indexOf(`--${name}`);
	return at >= 0 && argv[at + 1] ? (argv[at + 1] as string) : fallback;
}

const BINARY = arg(
	"app",
	resolve(root, "examples/perf-probe/dist/Perf probe visible.app/Contents/MacOS/crust-app"),
);

/** One bounded wait: resolves at the deadline, never polls. */
const after = (ms: number): Promise<"tick"> =>
	new Promise((done) => {
		const timer = setTimeout(() => done("tick"), ms);
		timer.unref?.();
	});

async function main(): Promise<number> {
	if (!takeLock()) {
		console.log(`visible-built: refusing, ${LOCK} exists. One visible probe at a time.`);
		return 1;
	}
	// Capture the whole Frontmost record: the restore helper needs the fullscreen flag too.
	const frontSaved = await captureFrontmost();
	const frontBefore = frontSaved?.name ?? "unknown";
	const childrenBefore = children();
	const startConditions = await snapshot();
	const display = displayBounds();
	let child: Bun.Subprocess | undefined;
	let row: Record<string, unknown> | null = null;
	let failure: string | null = null;
	const aboveSamples: number[] = [];
	const spawnedAt = performance.now();
	try {
		mkdirSync(SCRATCH, { recursive: true });
		try {
			readFileSync(ROW);
			rmSync(ROW, { force: true });
		} catch {
			// No stale row.
		}
		child = Bun.spawn([BINARY], {
			// A fresh data dir per run: no remembered window frame can overwrite the shaping.
			env: { ...process.env, CRUST_PERF_OUT: ROW, CRUST_DATA_DIR: SCRATCH },
			stdout: "pipe",
			stderr: "pipe",
		});
		const pid = child.pid;
		// Three samples of the stacking order while the window is up: the direct presentation proof.
		for (const at of [1200, 2600, 5000]) {
			const left = spawnedAt + at - performance.now();
			if (left > 0) await after(left);
			const fraction =
				display === null
					? -1
					: ownUncovered(pid, display.x, display.y, display.width, display.height);
			aboveSamples.push(fraction);
		}
		const deadline = spawnedAt + CAP_MS - performance.now();
		const outcome = await Promise.race([
			child.exited.then(() => "exit" as const),
			after(Math.max(0, deadline)).then(() => "timeout" as const),
		]);
		if (outcome === "timeout") {
			failure = `app still running at the ${CAP_MS} ms cap and was killed`;
			kill(pid);
		}
		try {
			const body = JSON.parse(readFileSync(ROW, "utf8")) as {
				mode?: string;
				row?: Record<string, unknown>;
			};
			if (body.mode === "present-error") {
				const detail = (body.row ?? {}) as Record<string, unknown>;
				failure = `${String(detail.error)} ${JSON.stringify(detail.readback ?? null)}`;
			} else if (body.mode !== "present" || body.row === undefined) {
				failure = `row file has no present row: ${JSON.stringify(Object.keys(body))}`;
			} else row = body.row;
		} catch (error) {
			if (failure === null)
				failure = `no row file: ${error instanceof Error ? error.message : String(error)}`;
		}
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	} finally {
		// Ordering: kill, wait bounded for the process to leave the process table, then restore
		// focus unconditionally (the built probe always activates), then read back what was restored.
		const pid = child?.pid ?? 0;
		if (pid > 0) kill(pid);
		let exited = true;
		if (pid > 0) {
			try {
				await waitFor(() => (alive(pid) ? undefined : true), 3000, "probe exit");
			} catch {
				exited = false;
			}
		}
		releaseLock();
		const restore = await restoreFocusVerified(frontSaved);
		const frontAfter = (await captureFrontmost())?.name ?? "unknown";
		const endConditions = await snapshot();
		const survivors = pid > 0 && alive(pid) ? [pid] : [];
		if (survivors.length > 0 && failure === null)
			failure = "probe process survived the finally";
		const refresh = refreshHz();
		const seconds = typeof row?.seconds === "number" ? row.seconds : 0;
		const frames = typeof row?.frames === "number" ? row.frames : 0;
		const droppedVsRefresh =
			refresh > 0 && seconds > 0 && frames > 0
				? Math.max(0, Math.round((seconds * 1000) / (1000 / refresh)) - frames)
				: null;
		await finishBundled({
			out,
			binary: BINARY,
			lock: LOCK,
			rows: row,
			aboveSamples,
			refreshHz: refresh,
			droppedVsRefresh,
			frontBefore,
			frontAfter,
			restore,
			exited,
			capMs: CAP_MS,
			spawnedAt,
			startConditions,
			endConditions,
			childrenBefore: childrenBefore.length,
			childrenAfter: children().length,
			survivors,
			failure,
		});
	}
	return failure === null && row !== null ? 0 : 1;
}

process.exitCode = await main();
