/**
 * Lane P: the one approved visible 60 Hz run for WebKit, 900x600 points on this screen.
 *
 * Guards, in order: an exclusive lock at `$TMPDIR/crust-visible.lock` so two lanes can never hold a
 * visible window at once; a free-spot search from the on-screen window list; and an occlusion check
 * after ordering back. If the window is covered, the run stops and says it needs an uncovered spot:
 * WebKit throttles an occluded page, so timing it would report the fake 55 Hz as if it were 60. The
 * window is never ordered front and never activated.
 *
 * The window lives in a `finally`: a throw, a refusal or a timeout still closes it and removes the
 * lock. Total visible time is asserted under 20 seconds.
 */
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { snapshot } from "../../../../src/cli/perf/conditions.ts";
import { waitFor } from "../../../harness/wait.ts";
import { perfNative } from "../../../../src/cli/perf/perf-native.ts";
import { alive, children, frontmost, kill } from "../../frame/proc.ts";
import { bootScene, type SceneBoot } from "./boot.ts";
import { ownUncovered, visibleFraction } from "./occlusion.ts";
import { assessFront, finishVisible } from "./visible-report.ts";
import { writeOcclusionRefusal } from "./visible-refusal.ts";
import {
	chooseSpot,
	LOCK,
	releaseLock,
	restoreFront,
	takeLock,
} from "./visible-lock.ts";

const root = resolve(import.meta.dir, "../../../..");
const publicDir = resolve(root, "examples/perf-probe/public/scene");
const out = resolve(root, "docs/reviews/perf/webkit-visible-60hz.json");
const POINTS = { width: 900, height: 600 };
const BUDGET_MS = 10_000;
const SAMPLES = 200;
const VISIBLE_CAP_MS = 20_000;
const MIN_FREE = 0.98;
// Owner-approved fronted run (2026-12-10): the window may be ordered front and take focus, so the
// pre-window occlusion refusal is skipped and the AppKit visible bit is the check instead.
const FRONT = process.argv.includes("--front");
async function main(): Promise<number> {
	if (process.env.CRUST_SCENE_VISIBLE !== "1") {
		console.log(
			"visible: refusing. A visible window needs the owner's approval for this run, recorded " +
				"as CRUST_SCENE_VISIBLE=1. Without it this exits before creating a window.",
		);
		return 1;
	}
	const frontBefore = frontmost();
	const childrenBefore = children();
	const startConditions = await snapshot();
	const chosen = chooseSpot(POINTS.width, POINTS.height);
	if (!FRONT && (chosen === null || chosen.fraction < MIN_FREE)) {
		const reason =
			"No candidate 900x600 spot is uncovered " +
			`(best ${chosen === null ? "unknown" : chosen.fraction.toFixed(3)}). This run needs an ` +
			"uncovered spot on the screen; it will not order the window front to find one, and a " +
			"covered window would only reproduce the throttled 55 Hz.";
		await writeOcclusionRefusal({
			out,
			points: POINTS,
			spot: chosen?.spot ?? null,
			fraction: chosen?.fraction ?? null,
			minFree: MIN_FREE,
			frontBefore,
			frontAfter: frontmost(),
			start: startConditions,
			end: await snapshot(),
			reason,
		});
		console.log(`visible: refusing before creating a window. ${reason}`);
		return 1;
	}
	if (!takeLock()) {
		console.log(
			`visible: refusing. ${LOCK} exists, so another lane holds the visible window. ` +
				"No second visible probe runs concurrently.",
		);
		return 1;
	}
	const spot = chosen?.spot ?? { x: 160, y: 120 };
	let boot: SceneBoot | undefined;
	let row: Record<string, unknown> | null = null;
	let failure: string | null = null;
	let code = 1;
	let afterFraction = -1;
	let occlusionState = -1;
	let frontDuring = "";
	let ownFraction = -1;
	const visibleFrom = performance.now();
	try {
		boot = await bootScene(
			publicDir,
			resolve(tmpdir(), "crust-visible-frame0.rgba"),
			{ width: POINTS.width * 2, height: POINTS.height * 2 },
			{ at: spot, holdOcclusion: false, front: FRONT },
		);
		afterFraction = visibleFraction(
			spot.x,
			spot.y,
			POINTS.width,
			POINTS.height,
		);
		occlusionState = boot.occlusionState;
		if (!FRONT && afterFraction < MIN_FREE) {
			failure =
				`window is occluded after ordering back (visible fraction ` +
				`${afterFraction.toFixed(2)}, AppKit occlusionState ${occlusionState}); a covered ` +
				"window is throttled, so these intervals would not be 60 Hz.";
		} else {
			const reply = JSON.parse(
				await boot.evaluate(
					`window.__scenePresent.present(${BUDGET_MS}, ${SAMPLES})`,
				),
			) as { ok?: boolean; started?: string };
			if (reply.ok !== true)
				failure = `page refused present mode: ${JSON.stringify(reply)}`;
			else {
				const incoming = (await boot.waitFor(1, BUDGET_MS + 15_000)) as {
					mode: string;
					row: Record<string, unknown>;
				}[];
				const body = incoming[0];
				if (body?.mode !== "present")
					failure = `unexpected result ${body?.mode ?? "none"}`;
				else row = body.row;
				// The occlusion verdict is read after the run, because AppKit computes it
				// asynchronously and an instant read after ordering front is still stale. A throttled
				// window is discarded, never reported as 60 Hz.
				if (FRONT && body?.mode === "present") {
					frontDuring = frontmost();
					occlusionState = Number(
						perfNative().perf_occlusion_state(boot.win) as bigint,
					);
					ownFraction = ownUncovered(
						process.pid,
						spot.x,
						spot.y,
						POINTS.width,
						POINTS.height,
					);
					const verdict = assessFront(row, occlusionState, ownFraction);
					if (verdict !== null) {
						failure = verdict;
						row = null;
					}
				}
			}
		}
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	} finally {
		const pids = [boot?.webPid ?? 0, boot?.gpuPid ?? null].filter((pid): pid is number => pid !== null && pid > 0);
		boot?.cleanup();
		for (const pid of pids) if (alive(pid)) kill(pid);		for (const pid of pids) {
			try {
				await waitFor(() => (alive(pid) ? undefined : true), 3000, `pid ${pid} exit`);
			} catch {
				// A survivor is reported in processGate rather than waited on.
			}
		}
		releaseLock();
		if (FRONT) await restoreFront(frontBefore);
		const visibleMs = performance.now() - visibleFrom;
		const frontAfter = frontmost();
		const frontRestored = frontAfter;
		const endConditions = await snapshot();
		const survivors = pids.filter((pid) => alive(pid));
		if (visibleMs > VISIBLE_CAP_MS && failure === null)
			failure = `visible time ${visibleMs.toFixed(0)} ms exceeds the ${VISIBLE_CAP_MS} ms cap`;
		code = await finishVisible({
			front: FRONT,
			lock: LOCK,
			out,
			spot,
			chosenFraction: chosen?.fraction ?? null,
			afterFraction,
			ownFraction,
			occlusionState,
			visibleMs,
			frontBefore,
			frontAfter,
			frontRestored,
			frontDuring,
			focusTaken: FRONT && frontDuring !== "" && frontDuring !== frontBefore,
			startConditions,
			endConditions,
			row,
			failure,
			survivors,
			childrenBefore: childrenBefore.length,
			childrenAfter: children().length,
		});
	}
	return code;
}

process.exitCode = await main();
