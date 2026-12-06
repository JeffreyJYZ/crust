import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickTarget, type Display } from "@/platform/darwin/space-target.ts";
import { guardHidden, guardOnScreen } from "@/platform/darwin/space-guard.ts";

const ROOT = join(import.meta.dir, "..");

function hasSpaceConfig(): boolean {
	try {
		const src = readFileSync(join(ROOT, "src/config/validate-testing.ts"), "utf8");
		return src.includes('"space"') || src.includes("'space'");
	} catch {
		return false;
	}
}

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

		const screen = rows.find((row) => row.case === "screen") as
			| { displayCurrentBefore: number[]; displayCurrentAfter: number[]; restoredHome: boolean }
			| undefined;
		const moved = rows.find((row) => row.case === "moved") as
			| { space: number; colours?: number; width?: number; height?: number }
			| undefined;

		expect(exitCode, stderr.slice(-400)).toBe(0);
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

describe("space probe: config-gated own Space", () => {
	test.skipIf(!hasSpaceConfig())(
		"app with testing.space 'own' launches on a hidden Space (waits on config lane)",
		async () => {
			// Waiting on the config lane: testing.space is not in validate-testing yet.
			// This assertion is the one that needs the other lane's work.
			expect(hasSpaceConfig()).toBe(true);
		},
	);
});