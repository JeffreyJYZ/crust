/**
 * The Butter sweep's activation ask: `always` when the run may front its window, `never` when it
 * may not. The off half is proven on the probe's own state: it asked for `never`, nothing captured
 * or restored, every launched pid answered inactive, and its detached group was reaped.
 */
import { expect, test } from "bun:test";

import { AX_NEEDS_ACTIVATION, childScript, sweepActivation } from "./butter-sweep-helpers.ts";
import { runSweepWithFocus, sweepFocusIo } from "./butter-sweep-focus.ts";
import { runSweepProbe } from "./butter-sweep-run.ts";
import { SWEEP } from "./butter-sweep-commands.ts";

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

test.serial("a sweep with activation off never activates", async () => {
	const dir = `${REPO}/.sweep-tmp`;
	await Bun.$`mkdir -p ${dir}/locales`.quiet();
	const cases = SWEEP.map((entry) =>
		entry.command === "accessibility.elementCount"
			? { ...entry, skip: AX_NEEDS_ACTIVATION }
			: entry,
	);
	const casesPath = `${dir}/cases-off.json`;
	await Bun.write(casesPath, JSON.stringify(cases));
	let gone = false;
	let childOut = "";
	let captured = 0;
	let restored = 0;
	const io = {
		capture: async () => {
			captured++;
			return undefined;
		},
		restore: async () => {
			restored++;
		},
		restoreVerified: async () => {
			restored++;
			return { restored: false };
		},
	};
	await runSweepWithFocus(
		async () => {
			await runSweepWithFocus(async () => {
				const run = await runSweepProbe({
					casesPath,
					dir,
					env: { CRUST_SWEEP_ACTIVATE: "0" },
				});
				gone = run.reap.gone;
				childOut = run.out;
			}, { restore: false, io });
		},
		{ io: sweepFocusIo, activated: true },
	);
	// The config asked for never, and the wrapper never captured or restored.
	expect(sweepActivation(false)).toBe("never");
	expect({ captured, restored }).toEqual({ captured: 0, restored: 0 });
	// Every launched probe reports its own activation, and this one answered inactive.
	const lines = childOut
		.split("\n")
		.filter((line) => line.startsWith("{"))
		.map((line) => JSON.parse(line) as { probe?: string; active?: boolean });
	const probe = lines.find((line) => line.probe === "activation");
	expect(probe?.active).toBe(false);
	expect(gone).toBe(true);
}, 120_000);
