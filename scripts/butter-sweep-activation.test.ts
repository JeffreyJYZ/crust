/**
 * The Butter sweep's activation ask: `always` when the run may front its window, `never` when it
 * may not, and a retry that re-fronts instead of the one-shot `on-demand` raise. The off half is
 * proven with a real child, because the point is that a run with no capture and restore still
 * leaves the human's frontmost app exactly where it was.
 */
import { expect, test } from "bun:test";

import { AX_NEEDS_ACTIVATION, childScript, sweepActivation } from "./butter-sweep-helpers.ts";
import { runSweepWithFocus } from "./butter-sweep-focus.ts";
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

test("the AX retry re-fronts on each attempt instead of the one-shot raise", () => {
	const script = childScript("/tmp/cases.json");
	expect(script.indexOf("raiseApp(appkitRaiseSends())")).toBeGreaterThan(
		script.indexOf("for (let attempt"),
	);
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
	await runSweepWithFocus(async () => {
		const child = Bun.spawn(["bun", "-e", childScript(casesPath)], {
			cwd: REPO,
			stdout: "ignore",
			stderr: "ignore",
			env: {
				...process.env,
				CRUST_TEST_CHILD: "1",
				CRUST_DATA_DIR: dir,
				CRUST_SIDECARS_DIR: dir,
				CRUST_SWEEP_ACTIVATE: "0",
			},
		});
		await child.exited;
		after = (await captureFrontmost())?.name;
		console.log(`frontmost after off sweep:  ${after ?? "(none)"}`);
	}, { restore: true });
	expect(after).toBe(before);
}, 120_000);
