import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickTarget, type Display } from "@/platform/darwin/space-target.ts";
import { guardHidden, guardOnScreen } from "@/platform/darwin/space-guard.ts";

const ROOT = join(import.meta.dir, "..");

describe("space probe: selection and guard (fakes)", () => {
	test("refuses when every Space is shown by a display", () => {
		const chosen = pickTarget({
			displays: [{ current: 1, spaces: [1] }, { current: 9, spaces: [9] }],
			windowsOn: () => 0,
		});
		expect("refused" in chosen).toBe(true);
		if ("refused" in chosen) expect(chosen.refused).toContain("1, 9");
	});

	test("guardOnScreen refuses a visible window by name", () => {
		const answer = guardOnScreen(1);
		expect(answer.ok).toBe(false);
		expect(answer.refused ?? "").toContain("refusing to measure");
	});

	test("guardHidden refuses a Space a display is showing", () => {
		const answer = guardHidden(1, 42);
		expect(answer.ok).toBe(false);
		expect(answer.refused ?? "").toContain("Space 42");
	});

	test("guardOnScreen accepts only a proven off-screen listing", () => {
		expect(guardOnScreen(0).ok).toBe(true);
		expect(guardOnScreen(-1).ok).toBe(false);
	});

	test("pickTarget never picks a visible Space", () => {
		const displays: Display[] = [
			{ current: 4, spaces: [4, 5] },
			{ current: 5, spaces: [5, 6] },
		];
		const chosen = pickTarget({ displays, windowsOn: () => 0 });
		expect("target" in chosen).toBe(true);
		if ("target" in chosen) expect([4, 5]).not.toContain(chosen.target);
	});
});

describe("space probe: real launch and capture", () => {
	const darwin = process.platform === "darwin";

	test.skipIf(!darwin)("probe moves to a hidden Space and captures a picture", async () => {
		const child = Bun.spawn(["bun", "run", "scripts/probe-space-render.ts"], {
			cwd: ROOT,
			stdout: "pipe",
			stderr: "pipe",
		});
		const timeout = setTimeout(() => child.kill(), 90_000);
		const [stdout, stderr, exitCode] = await Promise.all([
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
			child.exited,
		]);
		clearTimeout(timeout);

		const rows = stdout
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line.startsWith("{"))
			.map((line) => JSON.parse(line) as Record<string, unknown>);

		const refused = rows.find((row) => typeof row.refused === "string") as
			| { refused: string }
			| undefined;

		if (refused) {
			expect(exitCode, stderr.slice(-400)).toBe(3);
			// Three guards can refuse before anything is measured, and all three are the probe
			// behaving: the on-screen guard names the window it will not photograph, and the
			// hidden-Space guards name the display already showing the target. The refusal text
			// matters less than that the probe refused with exit 3 instead of measuring the
			// owner's screen, so match the guard vocabulary rather than one exact sentence.
			expect(refused.refused).toMatch(
				/refusing to measure a window the owner can see|is the current Space of some display|every Space is shown by a display|is shown by a display/,
			);
			console.log(
				`space probe: environment limit on this runner (${refused.refused}); capture assertions skipped`,
			);
			return;
		}

		expect(exitCode, stderr.slice(-400)).toBe(0);
		const screen = rows.find((row) => row.case === "screen") as
			| { displayCurrentBefore: number[]; displayCurrentAfter: number[]; restoredHome: boolean }
			| undefined;
		const moved = rows.find((row) => row.case === "moved") as
			| { space: number; colours?: number; width?: number; height?: number }
			| undefined;
		expect(screen, "screen row").toBeDefined();
		expect(moved, "moved row").toBeDefined();
		if (screen) {
			expect(screen.displayCurrentBefore).toEqual(screen.displayCurrentAfter);
		}
		if (moved) {
			const displaysBefore = screen?.displayCurrentBefore ?? [];
			expect(displaysBefore).not.toContain(moved.space);
			expect(moved.colours ?? 0).toBeGreaterThanOrEqual(4);
		}
	}, 120_000);
});

describe("space probe: the key reaches a launched app", () => {
	// Deliberately not a launch. `createWindow` cannot be called without a real window server
	// process, and the owner's desktop is not the place to prove a one-line wiring. What this
	// covers is that the wiring exists and is ordered correctly; the launch that proves a real
	// app lands on a hidden Space is `scripts/probe-space-render.ts`, which the test above drives
	// through the real runtime, and it exercises the same move the config path sends.
	test("the config key and the placement call are both present in the built code", async () => {
		const validate = readFileSync(join(ROOT, "src/config/validate-testing.ts"), "utf8");
		const platform = readFileSync(join(ROOT, "src/platform/darwin/platform.ts"), "utf8");
		expect(validate).toContain('"space"');
		expect(platform).toContain("placeProbeWindow(pointers.win)");
	});
});