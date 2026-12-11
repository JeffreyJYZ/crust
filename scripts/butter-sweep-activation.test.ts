/**
 * The Butter sweep's activation ask: `always` when the run may front its window, `never` when it
 * may not. The off half is proven with a real child: it cannot raise, and its detached group is
 * reaped before the restore so no dying process can pick the next app.
 */
import { expect, test } from "bun:test";

import { AX_NEEDS_ACTIVATION, childScript, sweepActivation } from "./butter-sweep-helpers.ts";
import { runSweepWithFocus } from "./butter-sweep-focus.ts";
import { runSweepProbe } from "./butter-sweep-run.ts";
import { SWEEP } from "./butter-sweep-commands.ts";
import { captureFrontmost } from "./harness/focus.ts";

const REPO = new URL("..", import.meta.url).pathname;

test("the generated probe asks for always when activating and never when off", () => {
	expect(sweepActivation(true)).toBe("always");
	expect(sweepActivation(false)).toBe("never");
	const script = childScript("/tmp/cases.json");
	expect(script).toContain('setTestingActivation(ACTIVATE ? "always" : "never")');
	expect(script).not.toContain("on-demand");
});

test("the AX row fronts the probe itself and judges its own activation", () => {
	const script = childScript("/tmp/cases.json");
	expect(script).toContain("const sends = appkitRaiseSends();");
	expect(script).toContain("raiseApp(sends);");
	expect(script).toContain("probeActive = sends.isActive(sends.sharedApp())");
	// An ambient frontmost change is not the probe's behaviour, so the verdict is gone entirely.
	expect(script).not.toContain("frontmostLost");
	expect(script).not.toContain("isNoWindows");
	expect(script).not.toContain("demandActivation()");
});

test("a sweep with activation off leaves the frontmost app untouched", async () => {
	const dir = `${REPO}/.sweep-tmp`;
	await Bun.$`mkdir -p ${dir}/locales`.quiet();
	const cases = SWEEP.map((entry) =>
		entry.command === "accessibility.elementCount"
			? { ...entry, skip: AX_NEEDS_ACTIVATION }
			: entry,
	);
	const casesPath = `${dir}/cases-off.json`;
	await Bun.write(casesPath, JSON.stringify(cases));
	const before = (await captureFrontmost())?.name;
	console.log(`frontmost before off sweep: ${before ?? "(none)"}`);
	let after: string | undefined;
	let gone = false;
	await runSweepWithFocus(async () => {
		const run = await runSweepProbe({
			casesPath,
			dir,
			env: { CRUST_SWEEP_ACTIVATE: "0" },
		});
		gone = run.reap.gone;
		after = (await captureFrontmost())?.name;
	}, { restore: true, activated: false });
	expect(gone).toBe(true);
	expect(after).toBe(before);
	const immediate = await captureFrontmost();
	console.log(`frontmost right after restore: ${immediate?.name ?? "(none)"}`);
	await Bun.sleep(2000);
	const late = await captureFrontmost();
	console.log(`frontmost 2s after restore: ${late?.name ?? "(none)"}`);
}, 120_000);
