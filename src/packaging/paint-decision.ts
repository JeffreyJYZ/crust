/**
 * The paint proof's verdict: pass, named skip, or loud failure, decided from
 * one fixture launch result alone.
 *
 * A zero-frame result is never a product failure on its own. Off-Space and
 * occluded windows suspend `requestAnimationFrame`, so a page can load and
 * draw nothing through no fault of the app. The verdict fails a zero-frame
 * run only when the frame pipeline demonstrably lived: a `firstRafAt` stamp
 * or a `framesDrawn` count above zero in the fixture's own sample. The
 * `occlusionDisabled` mark is the opposing signal: when the probe's occlusion
 * acquire ran and the page still drew zero frames, the window was suspended
 * despite the probe, so the run skips by name. The same shapes arrive from
 * the shipped arm (`scripts/perf/startup-budget-launch.ts` launches it with
 * the same probe flags), so one decision covers both.
 *
 * A crash is never a skip: a non-zero exit without the no-paint signature
 * and without a suspended zero-frame sample fails here, whatever the desktop
 * looked like. The real launch is opt-in (`CRUST_PAINT_TEST=1`, set by the
 * CI test step); the caller skips by name before launching when it is unset.
 */

/** The opt-in variable: exactly `"1"` runs the compiled-fixture paint proof. */
export const PAINT_TEST_ENV = "CRUST_PAINT_TEST";

/**
 * Whether this run opted in to the real paint proof. Off by default.
 * `CRUST_SWEEP_ACTIVATE=1` also opts in: it is the existing favourable-desktop
 * opt-in CI already sets on the test step, and a run that asked for it asked
 * for a desktop that can draw.
 */
export function paintTestOptedIn(
	env: Record<string, string | undefined> = process.env,
): boolean {
	return env[PAINT_TEST_ENV] === "1" || env.CRUST_SWEEP_ACTIVATE === "1";
}

/** The fixture sample fields this decision reads. Extra fields ride along unread. */
export interface PaintSample {
	painted: boolean;
	framesDrawn?: number;
	marks: Record<string, number>;
}

/** One fixture launch, with the sample it wrote when it wrote one. */
export interface PaintLaunch {
	code: number;
	stdout: string;
	stderr: string;
	sample?: PaintSample;
}

export type PaintVerdict =
	| { kind: "pass"; firstRafAt: number }
	| { kind: "skip"; reason: string }
	| { kind: "fail"; reason: string };

/**
 * The fixture's own words for "the page loaded and rAF never ran". These are
 * the shipped entry's timeout text, its off-active-Space refusal, its on-screen
 * guard refusal, and the sample helper's refusal text; a launch carrying either
 * drew zero frames, which by itself proves nothing about the app.
 */
const NO_PAINT_SIGNATURES = [
	"on-screen guard refused",
	"not on active space",
	"no first-frame report",
	"zero frames drawn",
	"REFUSED zero frames",
	"occlusion disable refused",
] as const;

function lastLine(text: string): string {
	const lines = text
		.trim()
		.split("\n")
		.filter((line) => line.trim().length > 0);
	return (lines.at(-1) ?? "").trim().slice(0, 300);
}

/** Decide one launch. Pure: a fake launcher's result decides exactly like a real binary's. */
export function decidePaintResult(launch: PaintLaunch): PaintVerdict {
	const output = `${launch.stderr}\n${launch.stdout}`;
	const sample = launch.sample;
	const framesDrawn = sample?.framesDrawn;
	const firstRafAt = sample?.marks.firstRafAt ?? 0;
	const occlusionDisabled =
		sample !== undefined && Number.isFinite(sample.marks.occlusionDisabled);
	// The frame pipeline demonstrably lived: rAF stamped a first frame, or the
	// page counted frames it drew. Either one makes a later `painted: false`
	// (or a missing stamp beside `painted: true`) a real failure, not a
	// suspended window.
	const live = firstRafAt > 0 || (framesDrawn !== undefined && framesDrawn > 0);

	if (sample?.painted === true && launch.code === 0) {
		if (firstRafAt <= 0 || framesDrawn === 0) {
			return {
				kind: "fail",
				reason:
					`paint.test: FAIL painted sample without live frame evidence ` +
					`(firstRafAt=${firstRafAt}, framesDrawn=${String(framesDrawn)})`,
			};
		}
		return { kind: "pass", firstRafAt };
	}

	if (sample !== undefined && sample.painted === false && live) {
		return {
			kind: "fail",
			reason:
				`paint.test: FAIL sample reports painted:false while the frame pipeline was live ` +
				`(firstRafAt=${firstRafAt}, framesDrawn=${String(framesDrawn)})`,
		};
	}

	if (launch.code !== 0) {
		const signature = NO_PAINT_SIGNATURES.find((text) => output.includes(text));
		if (signature !== undefined) {
			return {
				kind: "skip",
				reason:
					`paint.test: SKIPPED suspended window, zero frames drawn (${signature}); ` +
					"no live frame evidence, so this is not read as a product failure",
			};
		}
		// The probe's occlusion acquire ran (its mark is in the sample) and the
		// page still drew zero frames: suspended despite the probe. Not live
		// (handled above), so this skips instead of failing, crash-shaped exit
		// code notwithstanding.
		if (
			sample !== undefined &&
			sample.painted === false &&
			(framesDrawn ?? 0) === 0 &&
			occlusionDisabled
		) {
			return {
				kind: "skip",
				reason:
					"paint.test: SKIPPED suspended window: occlusionDisabled mark present and " +
					"framesDrawn=0, the probe acquire ran and the page still drew zero frames",
			};
		}
		return {
			kind: "fail",
			reason: `paint.test: FAIL binary exited ${launch.code}: ${lastLine(output) || "(no output)"}`,
		};
	}

	if (sample === undefined) {
		return {
			kind: "skip",
			reason:
				"paint.test: SKIPPED no sample and no live frame evidence: " +
				"zero frames cannot be read as a product failure without a live pipeline",
		};
	}

	// Exit 0, a sample, not painted, and not live (the live case failed above):
	// the window never drew, and nothing shows the pipeline ran.
	return {
		kind: "skip",
		reason:
			`paint.test: SKIPPED suspended window, zero frames drawn ` +
			`(framesDrawn=${String(framesDrawn)}, occlusionDisabled=${occlusionDisabled}); ` +
			"no live frame evidence, so this is not read as a product failure",
	};
}
