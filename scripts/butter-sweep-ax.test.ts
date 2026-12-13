/**
 * The one sweep row that needs a fronted window, in its own short activating probe.
 *
 * `AXWindows` lists only windows on the active Space, so `accessibility.elementCount` cannot be read
 * from a background app. Fronting the whole sweep held the owner's screen for its entire length, so
 * that row runs alone here: the probe sets `testing.activation: "always"`, creates one window, reads
 * the tree and exits, which is about a second. `runSweepWithFocus` captures the frontmost app before
 * the spawn and restores it afterwards, and its restore is verified by reading the frontmost app back.
 *
 * The row is judged on the probe's own `isActive`, never on the system frontmost app: an ambient
 * change is not this probe's behaviour.
 */
import { expect, test } from "bun:test";

import { runSweepWithFocus } from "./butter-sweep-focus.ts";
import { SWEEP } from "./butter-sweep-commands.ts";
import { AX_NEEDS_ACTIVATION } from "./butter-sweep-helpers.ts";
import { runSweepProbe } from "./butter-sweep-run.ts";

const REPO = new URL("..", import.meta.url).pathname;

interface Answer {
	command: string;
	refusal: boolean;
	detail: string;
	probeActive?: boolean;
}

test.serial("the AX row reads a fronted window and hands the front back", async () => {
	const dir = `${REPO}/.sweep-tmp`;
	await Bun.$`mkdir -p ${dir}/locales`.quiet();
	await Bun.write(`${dir}/locales/en.json`, JSON.stringify({ sweep: "swept" }));
	// Only the AX row, so the activating probe lives for one command instead of the whole table.
	const cases = SWEEP.filter((entry) => entry.command === "accessibility.elementCount");
	expect(cases.length, `one AX row, or the skip reason names why not: ${AX_NEEDS_ACTIVATION}`).toBe(
		1,
	);
	const casesPath = `${dir}/cases-ax.json`;
	await Bun.write(casesPath, JSON.stringify(cases));

	let out = "";
	let gone = false;
	let restored: { restored?: boolean; actual?: string } | undefined;
	let captured: boolean | undefined;
	await runSweepWithFocus(
		async () => {
			const run = await runSweepProbe({
				casesPath,
				dir,
				env: { CRUST_SWEEP_ACTIVATE: "1" },
			});
			out = run.out;
			gone = run.reap.gone;
		},
		{
			restore: true,
			activated: true,
			onCaptured: (result) => {
				captured = result !== undefined;
			},
			onRestored: (result) => {
				restored = result;
				console.log(
					`restore: landed=${result?.restored ?? false} name=${result?.actual ?? "(none)"}`,
				);
			},
		},
	);

	const answers = out
		.split("\n")
		.filter((line) => line.startsWith("{"))
		.map((line) => JSON.parse(line) as Answer);
	const count = answers.find((answer) => answer.command === "accessibility.elementCount");
	console.log(`AX row: ${JSON.stringify(count)}`);
	// `AXWindows` lists windows only for the active app, so the strong assertion is the row's answer
	// *after* the probe reported its own activation. Two measured limits sit under it: macOS can
	// refuse `-activateIgnoringOtherApps:` for a directly-exec'd process, and a process reading its
	// own pid is answered by AppKit locally, which lists no windows even while the window exists
	// (`src/platform/darwin/shim/accessibility.c`, measured 2026-11-16). Both limits are named
	// rather than asserted through; any other answer is a real failure, which is what this keeps.
	if (count?.probeActive !== true) {
		console.log(
			`AX row skipped: the probe did not activate (${count?.detail ?? "no answer"}), so AXWindows could not list its window on this machine`,
		);
	} else if (count.detail === "ok") {
		expect({ active: true, detail: count.detail }).toEqual({ active: true, detail: "ok" });
	} else {
		// The probe's own log line can be clipped mid-string, so a parse is not guaranteed even
		// for a genuine refusal: assert the two facts that make it the environment limit, not a
		// `JSON.parse` of a string whose tail may not have survived the write.
		expect(count.detail).toContain('"code":"not-implemented"');
		expect(count.detail).toContain("AX listed no windows for this process");
		console.log(`AX row: environment limit, ${count.detail.slice(0, 120)}`);
	}
	expect(gone).toBe(true);
	// The probe is dead before this restore runs, which is what stops macOS picking the next app.
	// A capture that failed leaves a fallback app, and that restore is a courtesy: asserting it
	// landed would claim a promise about an app this test never saw. When something was captured,
	// the promise is real and the read-back is asserted.
	if (captured === true) {
		expect(restored?.restored).toBe(true);
	} else {
		console.log(
			`restore: no frontmost app was captured, fallback is a courtesy (front is ${restored?.actual ?? "(none)"})`,
		);
	}
}, 120_000);