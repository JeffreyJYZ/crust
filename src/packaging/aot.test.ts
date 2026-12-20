/**
 * The gate used to answer "does this Bun accept `--aot`" and fall back to a JIT compile. Bun
 * 1.5 made `bun compile --trim` the only path crust builds with, so the probe is now a
 * minimum-version gate with no fallback: a toolchain that has `compile` passes silently, and
 * stable 1.4.x (which answers `Script not found compile`) fails the build with the minimum
 * named. Both answers are pinned here, so the test is portable across the toolchain pins.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { assertBunCompile, bunVersion, MINIMUM_BUN, supportsBunCompile } from "./aot";

describe("the bun compile gate", () => {
	test("answers yes on Bun 1.5+, and no on the 1.4 toolchain pins of old CI", () => {
		expect(MINIMUM_BUN).toBe("1.5.0");
		const dir = mkdtempSync(join(tmpdir(), "crust-compile-gate-"));
		try {
			const entry = join(dir, "entry.ts");
			const out = join(dir, "probe");
			writeFileSync(entry, "console.log(1)\n");
			const real = Bun.spawnSync(["bun", "compile", "--trim", "--outfile", out, entry], {
				stdout: "ignore",
				stderr: "ignore",
			});
			const works = real.exitCode === 0 && existsSync(out);
			expect(supportsBunCompile()).toBe(works);
			expect(supportsBunCompile()).toBe(supportsBunCompile());
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("assertBunCompile passes silently on a toolchain that has compile, and refuses by name otherwise", () => {
		if (supportsBunCompile()) {
			expect(() => assertBunCompile()).not.toThrow();
			return;
		}
		expect(() => assertBunCompile()).toThrow(
			`crust needs bun >= ${MINIMUM_BUN} (bun compile --trim); found ${bunVersion()}`,
		);
	});

	test("bunVersion names the running toolchain", () => {
		expect(bunVersion()).toMatch(/^\d+\.\d+\.\d+/);
	});
});
