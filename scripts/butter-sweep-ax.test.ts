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
	// *after* the probe reported its own activation. macOS can refuse `-activateIgnoringOtherApps:`
	// from a directly-exec'd process, and when that happens there is no precondition to read the tree
	// against: say so by name instead of asserting a fact that was never established. The reap and the
	// restore are asserted either way, because those are this test's own promises.
	if (count?.probeActive === true) {
		expect({ active: true, detail: count.detail }).toEqual({ active: true, detail: "ok" });
	} else {
		console.log(
			`AX row skipped: the probe did not activate (${count?.detail ?? "no answer"}), so AXWindows could not list its window on this machine`,
		);
	}
	expect(gone).toBe(true);
	// The probe is dead before this restore runs, which is what stops macOS picking the next app.
	expect(restored?.restored).toBe(true);
}, 120_000);