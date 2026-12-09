import { describe, expect, test } from "bun:test";
import { formatStructuralSummary } from "./startup-structural-checks.ts";

const STRUCTURAL_PASS = JSON.stringify({
	bytecodeFellBack: false,
	binaryStarted: "yes",
	paint: "drawn",
	modules: 87,
	moduleCeiling: 100,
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

	test("paint skipped off the active space renders by that name", () => {
		const log = STRUCTURAL_PASS.replace('"drawn"', '"skipped:no-active-space"');
		const summary = formatStructuralSummary(log, 0);
		expect(summary).toContain(
			"paint: SKIPPED (no-active-space, environmental, neither pass nor fail)",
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
