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
import { alive, children, frontmost, kill } from "../../frame/proc.ts";
import { displayBounds, ownUncovered } from "./occlusion.ts";
import { refreshHz } from "./window-shape.ts";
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
	const frontBefore = frontmost();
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
		const pid = child?.pid ?? 0;
		if (pid > 0 && alive(pid)) kill(pid);
		releaseLock();
		const frontAfter = frontmost();
		if (frontAfter !== frontBefore) restoreFront(frontBefore);
		const frontRestored = frontmost();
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
		const payload = {
			at: new Date().toISOString(),
			stack: "webkit",
			bundled: BINARY,
			window: { points: { width: 900, height: 600 }, ordered: "front", activated: true },
			lock: LOCK,
			frontmost: { before: frontBefore, after: frontAfter, restored: frontRestored },
			visibility: { windowServerUncoveredAbove: aboveSamples },
			capMs: CAP_MS,
			elapsedMs: performance.now() - spawnedAt,
			conditions: { start: startConditions, end: endConditions },
			row,
			refreshHz,
			droppedVsRefresh,
			osHop: "unmeasured",
			failure,
			processGate: {
				childrenBefore: childrenBefore.length,
				childrenAfter: children().length,
				survivors,
			},
		};
		await Bun.write(out, `${JSON.stringify(payload, null, 2)}\n`);
		console.log(`visible-built: wrote ${out}`);
		if (row !== null) {
			const f = (k: string): string => String(row?.[k] ?? "n/a");
			console.log(
				`visible-built interval p50 ${f("intervalP50")} p95 ${f("intervalP95")} p99 ` +
					`${f("intervalP99")} max ${f("intervalMax")} over ${f("frames")} frames ` +
					`(${f("fps")} fps, visibility ${f("visibility")})`,
			);
			console.log(
				`visible-built dropped ${f("droppedOver60")} jank ${f("jankOver2x")} latency p50 ` +
					`${f("latencyP50")} p95 ${f("latencyP95")} over ${f("latencySamples")} samples`,
			);
		}
		console.log(
			`visible-built: WindowServer uncovered above ${aboveSamples.map((v) => v.toFixed(2)).join(", ")}`,
		);
		console.log(
			`visible-built: frontmost ${frontBefore} -> ${frontAfter} -> ${frontRestored} ` +
				`${frontBefore === frontRestored ? "UNCHANGED" : "RESTORED"}`,
		);
		console.log(
			`visible-built: refresh ${refresh.toFixed(3)} Hz dropped ${droppedVsRefresh} ` +
				`frame ${JSON.stringify(row?.windowFrame ?? null)} level ${String(row?.windowLevel ?? "n/a")}`,
		);
		console.log(
			`visible-built: elapsed ${(performance.now() - spawnedAt).toFixed(0)} ms load ` +
				`${startConditions.load.one} -> ${endConditions.load.one}`,
		);
		if (failure !== null) console.log(`visible-built: FAIL ${failure}`);
	}
	return failure === null && row !== null ? 0 : 1;
}

process.exitCode = await main();
