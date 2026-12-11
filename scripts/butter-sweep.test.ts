/**
 * The live Butter sweep: every mapped plugin command, driven against the **real** darwin platform.
 * A row's evidence is "the command ran here and did not refuse", which is what a hollow row cannot
 * produce, the coverage table has been wrong twice, so the table is not the proof.
 *
 * The sweep runs in a child process: starting AppKit installs the main menu, and `menu.test.ts` /
 * `shim.test.ts` both assert a process without one. In-process, a full-suite run made `shim.test.ts`
 * fail while it passed alone, a leak between test files.
 */
import { afterAll, describe, expect, test } from "bun:test";

import { SWEEP } from "./butter-sweep-commands.ts";
import { AX_NEEDS_ACTIVATION, sweepActivates } from "./butter-sweep-helpers.ts";
import { runSweepWithFocus } from "./butter-sweep-focus.ts";
import { runSweepProbe } from "./butter-sweep-run.ts";
import { captureFrontmost } from "./harness/focus.ts";

const REPO = new URL("..", import.meta.url).pathname;

/**
 * Activation is on by default now: the restore wrapper captures the frontmost app before the
 * child spawns and restores it after, which is what makes activating acceptable. The AX tree read
 * needs the app on the active Space; `CRUST_SWEEP_ACTIVATE=0` turns activation off and skips that row.
 */
const ACTIVATE = sweepActivates();

/** The table this run drives: without activation the AX-dependent row is skipped by its reason. */
const cases = ACTIVATE
	? SWEEP
	: SWEEP.map((entry) =>
			entry.command === "accessibility.elementCount"
				? { ...entry, skip: AX_NEEDS_ACTIVATION }
				: entry,
		);

interface Answer {
	command: string;
	refusal: boolean;
	detail: string;
	/** The AX row's own app activation, so the row is judged on the probe, not on ambient focus. */
	probeActive?: boolean;
}

describe("butter sweep, every mapped command runs on the real platform", () => {
	let answers: Answer[] = [];
	let exitCode = -1;

	afterAll(() => {
		// Focus is restored by runSweepWithFocus around the spawn, which also covers a child crash.
	});

	test("the child drives every case and reports one answer each", async () => {
		// The working directory the plugin's relative paths resolve against, and the i18n catalogue
		// the sweep loads: a plugin whose catalogue is the app's to supply refuses every read until
		// one exists, which is accurate and would read like a gap.
		const dir = `${REPO}/.sweep-tmp`;
		await Bun.$`mkdir -p ${dir}/locales`.quiet();
		await Bun.write(`${dir}/locales/en.json`, JSON.stringify({ sweep: "swept" }));
		// A declared sidecar and its manifest, so `sidecar.spawn` has a name the build would have copied.
		await Bun.write(`${dir}/sweep.sh`, "#!/bin/sh\necho sidecar-ok\n");
		await Bun.$`chmod 755 ${dir}/sweep.sh`.quiet();
		await Bun.write(`${dir}/crust-sidecars.json`, JSON.stringify(["sweep.sh"]));
		const casesPath = `${dir}/cases.json`;
		await Bun.write(casesPath, JSON.stringify(cases));

		// An activating child starts a real AppKit platform with activate: "always", so it takes
		// focus. `runSweepWithFocus` captures the frontmost app before the spawn and restores that
		// same app from a finally around the whole spawn, so a throw, a failed assertion in this
		// test body and a timed out child all restore. No caller `probe-run` wrapping is required:
		// this test restores itself, and that is the guarantee, not a convention. With activation
		// off nothing is captured or restored: the default run must leave focus where the owner put it.
		let out = "";
		let err = "";
		let gone = false;
		await runSweepWithFocus(
			async () => {
				const run = await runSweepProbe({ casesPath, dir });
				out = run.out;
				err = run.err;
				exitCode = run.exitCode;
				gone = run.reap.gone;
			},
			{
				restore: ACTIVATE,
				activated: ACTIVATE,
				onRestored: (result) => {
					console.log(
						`restore: landed=${result?.restored ?? false} name=${result?.actual ?? "(none)"}`,
					);
				},
			},
		);
		if (ACTIVATE) {
			const after = await captureFrontmost();
			console.log(`frontmost right after restore: ${after?.name ?? "(none)"}`);
			await Bun.sleep(2000);
			const late = await captureFrontmost();
			console.log(`frontmost 2s after restore: ${late?.name ?? "(none)"}`);
		}

		answers = out
			.split("\n")
			.filter((line) => line.startsWith("{"))
			.map((line) => JSON.parse(line) as Answer)
			// The probe's own activation report has no command; the rows below do.
			.filter((entry) => typeof entry.command === "string");

		const driven = cases.filter((entry) => entry.skip === undefined).map(
			(entry) => entry.command,
		);
		expect(answers.map((answer) => answer.command).sort()).toEqual([...driven].sort());
		// A crash in the child would leave answers empty and the equality above would fail; print
		// the reason here so a red run says why instead of naming a missing command.
		if (exitCode !== 0) console.log(`sweep child exited ${exitCode}: ${err.slice(0, 400)}`);
		expect(exitCode).toBe(0);
		// The restore ran only after this, so no probe process could pick the next app on exit.
		expect(gone).toBe(true);
	}, 120_000);

	test("not one driven command answers not-implemented", () => {
		expect(answers.length).toBeGreaterThan(0);
		const refusals = answers.filter((answer) => answer.refusal);
		// The failure message carries the answer, so a red run names the capability rather than a count.
		expect(refusals.map((answer) => `${answer.command}: ${answer.detail}`)).toEqual([]);
	});

	if (!ACTIVATE) {
		// The AX tree read is the only row that depends on AXWindows, and it is skipped off.
		test.skip(`skipped: ${AX_NEEDS_ACTIVATION}`);
	} else {
		test("the AX row is judged on the probe's own activation, not the system frontmost app", () => {
			// The probe fronts its own window and reports its own `isActive`; an ambient frontmost
			// change is not this row's behaviour, so it can neither pass nor fail it.
			const count = answers.find((answer) => answer.command === "accessibility.elementCount");
			console.log(`AX row: ${JSON.stringify(count)}`);
			expect({ active: count?.probeActive, detail: count?.detail }).toEqual({
				active: true,
				detail: "ok",
			});
		});
	}

	test("no driven command is missing from the runtime, and no command is missing from the table", () => {
		expect(
			answers.filter(
				(answer) => answer.detail === "NO-PLUGIN" || answer.detail === "NO-COMMAND",
			),
		).toEqual([]);
	});

	test("every skip carries a reason that is not the capability itself", () => {
		for (const entry of cases) {
			if (entry.skip === undefined) continue;
			expect({ command: entry.command, reasoned: entry.skip.length > 40 }).toEqual({
				command: entry.command,
				reasoned: true,
			});
			// A skip must not say "not implemented", that is the gap this sweep exists to find.
			expect({ command: entry.command, hides: /not.implemented/i.test(entry.skip) }).toEqual({
				command: entry.command,
				hides: false,
			});
		}
	});

	test("the table covers every command the runtime registers", async () => {
		const registered = Bun.file(new URL("../.sweep-tmp/registered.json", import.meta.url));
		if (await registered.exists()) {
			const names = (await registered.json()) as Record<string, string[]>;
			const listed = new Set(SWEEP.map((entry) => entry.command));
			const missing: string[] = [];
			for (const [plugin, commands] of Object.entries(names)) {
				for (const command of commands) {
					if (!listed.has(`${plugin}.${command}`)) missing.push(`${plugin}.${command}`);
				}
			}
			expect(missing).toEqual([]);
		}
	});
});
