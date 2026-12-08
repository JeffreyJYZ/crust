import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countEntryModules } from "./startup-module-count.ts";
import {
	BYTECODE_FALLBACK_LINE,
	bytecodeFellBack,
	classifyBinaryStart,
	exceedsModuleCeiling,
	formatStructuralSummary,
	MODULE_COUNT_CEILING,
} from "./startup-structural-checks.ts";

const STRUCTURAL_PASS = JSON.stringify({
	bytecodeFellBack: false,
	binaryStarted: "yes",
	paint: "drawn",
	modules: 87,
	moduleCeiling: 100,
});

describe("the bytecode check", () => {
	test("reads the fallback line a plain compile prints", () => {
		expect(bytecodeFellBack(`  ${BYTECODE_FALLBACK_LINE}, which bytecode cannot compile`)).toBe(
			true,
		);
		expect(bytecodeFellBack("built dist/Startup app arm.app in 1.2s")).toBe(false);
	});
});

describe("the module ceiling", () => {
	test("sits over the current-main count with headroom", () => {
		// The static counter reads 89 on current main; #218 stamped 100 on the
		// compiled entry (87 before the occlusion probe modules, 261 before
		// the entry fixes). The ceiling sits over both readings.
		expect(MODULE_COUNT_CEILING).toBe(110);
		expect(exceedsModuleCeiling(89)).toBe(false);
		expect(exceedsModuleCeiling(87)).toBe(false);
		expect(exceedsModuleCeiling(261)).toBe(true);
	});

	test("passes exactly at the ceiling and fails above it", () => {
		expect(exceedsModuleCeiling(MODULE_COUNT_CEILING)).toBe(false);
		expect(exceedsModuleCeiling(MODULE_COUNT_CEILING + 1)).toBe(true);
	});
});

describe("countEntryModules", () => {
	test("counts static runtime imports only: no type-only, dynamic or external", () => {
		const root = mkdtempSync(join(tmpdir(), "crust-module-count-"));
		try {
			mkdirSync(join(root, "src"), { recursive: true });
			writeFileSync(
				join(root, "package.json"),
				JSON.stringify({ exports: { ".": "./src/index.ts" } }),
			);
			writeFileSync(join(root, "src/index.ts"), 'import "./g.ts";\n');
			writeFileSync(join(root, "src/g.ts"), "export const g = 1;\n");
			writeFileSync(join(root, "src/f.ts"), "export const f = 1;\n");
			writeFileSync(join(root, "b.ts"), 'import "./entry.ts";\nexport const b = 1;\n');
			writeFileSync(join(root, "c.ts"), "export type C = number;\n");
			writeFileSync(join(root, "d.ts"), "export const d = 1;\n");
			writeFileSync(join(root, "e.ts"), "export const e = 1;\n");
			writeFileSync(
				join(root, "entry.ts"),
				[
					'import "./b.ts";',
					'import "./e.ts";',
					'import type { C } from "./c.ts";',
					'import { cac } from "cac";',
					'import { f } from "@/f.ts";',
					'import "crust";',
					"export const load = () => import('./d.ts');",
					"export const entry = [cac, f];",
				].join("\n"),
			);
			// entry, b (cycle back deduped), e, f via @/, crust -> src/index, g: six.
			expect(countEntryModules(join(root, "entry.ts"), root)).toBe(6);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("classifyBinaryStart", () => {
	test("a painted sample is started and drawn", () => {
		expect(
			classifyBinaryStart({
				code: 0,
				output: "",
				painted: true,
				timedOut: false,
				windowAvailable: true,
			}),
		).toEqual({ started: "yes", paint: "drawn" });
	});

	test("a paint refusal still proves the binary started", () => {
		expect(
			classifyBinaryStart({
				code: 1,
				output: "no first-frame report in 20000 ms: zero frames drawn",
				painted: false,
				timedOut: false,
				windowAvailable: true,
			}),
		).toEqual({ started: "yes", paint: "skipped" });
	});

	test("still running at the launcher timeout proves the start", () => {
		expect(
			classifyBinaryStart({
				code: null,
				output: "",
				painted: false,
				timedOut: true,
				windowAvailable: true,
			}),
		).toEqual({ started: "yes", paint: "skipped" });
	});

	test("a crash is not started, and no window skips by name", () => {
		expect(
			classifyBinaryStart({
				code: 1,
				output: "dyld: library not loaded",
				painted: false,
				timedOut: false,
				windowAvailable: true,
			}),
		).toEqual({ started: "no", paint: "unmeasured" });
		expect(
			classifyBinaryStart({
				code: 1,
				output: "",
				painted: false,
				timedOut: false,
				windowAvailable: false,
			}),
		).toEqual({ started: "skipped", paint: "skipped" });
	});
});

describe("formatStructuralSummary", () => {
	test("a pass names bytecode, modules and start", () => {
		const summary = formatStructuralSummary(STRUCTURAL_PASS, 0);
		expect(summary).toContain("## Startup structural checks");
		expect(summary).toContain("PASS (structural checks)");
		expect(summary).toContain("bytecode fallback line: absent");
		expect(summary).toContain("module count before entry first line: 87 (ceiling 110)");
		expect(summary).toContain("built binary starts: yes");
		expect(summary).toContain("paint: drawn");
	});

	test("paint skipped renders as skipped, never as a paint pass", () => {
		const log = STRUCTURAL_PASS.replace('"drawn"', '"skipped"');
		const summary = formatStructuralSummary(log, 0);
		expect(summary).toContain("PASS (structural checks)");
		expect(summary).toContain(
			"paint: SKIPPED (no-paint, environmental, neither pass nor fail)",
		);
	});

	test("each failed check is named", () => {
		const log = JSON.stringify({
			bytecodeFellBack: true,
			binaryStarted: "no",
			paint: "unmeasured",
			modules: 261,
			moduleCeiling: 100,
		});
		const summary = formatStructuralSummary(log, 1);
		expect(summary).toContain("FAIL:");
		expect(summary).toContain("bytecode fell back");
		expect(summary).toContain("built binary did not start");
		expect(summary).toContain("module count over ceiling");
	});

	test("no JSON line renders the failure instead of throwing", () => {
		const summary = formatStructuralSummary(
			"startup-structural: FAIL crust build exited 1: boom",
			1,
		);
		expect(summary).toContain("FAIL");
		expect(summary).toContain("crust build exited 1");
	});
});
