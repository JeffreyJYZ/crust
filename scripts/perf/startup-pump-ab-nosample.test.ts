import { describe, expect, test } from "bun:test";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { armLabel, measureArm, NoSampleError } from "./startup-budget-arms.ts";
import type { LaunchOptions } from "./startup-budget-launch.ts";
import { missingSampleRefusal } from "./startup-pump-ab-check.ts";

/** Where the drivers write, the directory `measureArm` reads from and cleans. */
const SAMPLES_DIR = join(resolve(import.meta.dir, "../.."), "docs/reviews/perf/startup");
const WHERE = "cell=control seq=1 warmup=true label=startup-pump-ab-control-nosample-1";

/** A fake app launch: the env names the out path and label, the fake decides what, if anything, lands there. */
function fakeAppLaunch(write: (out: string, label: string) => void) {
	return async (
		_cmd: string[],
		options?: LaunchOptions,
	): Promise<{ code: number; stdout: string; stderr: string }> => {
		write(
			options?.env?.CRUST_STARTUP_OUT as string,
			options?.env?.CRUST_STARTUP_LABEL as string,
		);
		return { code: 0, stdout: "", stderr: "" };
	};
}

const PAYLOAD = {
	totalMs: 120,
	afterSnapshotMs: 100,
	painted: true,
	framesDrawn: 3,
	marks: { conditionsDone: 20 },
	nativeMarks: { appLoadDone: 1_000_000, firstPumpEntered: 8_000_000 },
};

describe("a launch that produces no sample refuses by name", () => {
	test("a fake launch that writes nothing gives the named refusal, never a raw ENOENT", async () => {
		const stamp = "nosamplewrites1";
		const round = "nosamplewrites1";
		const expected = join(SAMPLES_DIR, `${armLabel("app", round, stamp)}.json`);
		rmSync(expected, { force: true });
		let caught: unknown;
		try {
			await measureArm("app", round, stamp, "bare-launch", {
				launchFn: fakeAppLaunch(() => {}),
			});
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(NoSampleError);
		const refusal = missingSampleRefusal(WHERE, "control", caught as NoSampleError);
		expect(refusal).toContain("startup-pump-ab: REFUSED");
		expect(refusal).toContain(WHERE);
		expect(refusal).toContain("cell=control");
		expect(refusal).toContain("launch produced no sample");
		expect(refusal).toContain(`${armLabel("app", round, stamp)}.json`);
		expect(refusal).toContain("wrote no sample file");
		expect(refusal).not.toContain("ENOENT");
	});

	test("a fake launch under the wrong stamp is detected and named, not read as absent", async () => {
		const stamp = "rightstamp1";
		const round = "wrongstamp1";
		const expected = join(SAMPLES_DIR, `${armLabel("app", round, stamp)}.json`);
		const wrongName = `startup-budget-app-wrongstamp9-${round}.json`;
		const wrongPath = join(SAMPLES_DIR, wrongName);
		rmSync(expected, { force: true });
		rmSync(wrongPath, { force: true });
		let caught: unknown;
		try {
			await measureArm("app", round, stamp, "bare-launch", {
				launchFn: fakeAppLaunch(() => {
					writeFileSync(
						wrongPath,
						`${JSON.stringify({ label: wrongName, ...PAYLOAD })}\n`,
					);
				}),
			});
		} catch (error) {
			caught = error;
		} finally {
			rmSync(wrongPath, { force: true });
			rmSync(expected, { force: true });
		}
		expect(caught).toBeInstanceOf(NoSampleError);
		expect((caught as NoSampleError).wrongStampPaths).toEqual([wrongPath]);
		const refusal = missingSampleRefusal(WHERE, "control", caught as NoSampleError);
		expect(refusal).toContain("REFUSED");
		expect(refusal).toContain("different stamp");
		expect(refusal).toContain(wrongName);
		expect(refusal).toContain(`${armLabel("app", round, stamp)}.json`);
		expect(refusal).not.toContain("wrote no sample file");
	});

	test("a correct write returns the marks the pump verdict reads, with no second read", async () => {
		const stamp = "rightstamp2";
		const round = "passthrough1";
		const expected = join(SAMPLES_DIR, `${armLabel("app", round, stamp)}.json`);
		rmSync(expected, { force: true });
		const sample = await measureArm("app", round, stamp, "bare-launch", {
			launchFn: fakeAppLaunch((out, label) => {
				writeFileSync(out, `${JSON.stringify({ label, ...PAYLOAD })}\n`);
			}),
		});
		expect(sample.totalMs).toBe(120);
		expect(sample.nativeMarks).toEqual(PAYLOAD.nativeMarks);
		expect(sample.marks).toEqual(PAYLOAD.marks);
		expect(existsSync(expected)).toBe(false);
	});
});
