/**
 * C5/C20 — the panel table's takeover order.
 *
 * `open_panel.c` and `save_panel.c` shared one panel pointer, one answered flag and one path list, and
 * each took them over with `panel_reset()` followed by assigning the pointer. That gap is the defect:
 * a second request landing between the clear and the assignment saw "no sheet", passed the busy
 * check, and wiped the answer of the pick still on screen.
 *
 * `panel_take_over` writes the pointer and the unanswered flag FIRST and clears the path table second,
 * and no request path calls `panel_reset` any more. Pinned against the source because the C needs AppKit
 * to run; a live second-request race is the macOS GUI job.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "shim");
const part = (name: string): string => readFileSync(join(DIR, name), "utf8");
const PANELS = part("panels.c");
const OPEN = part("open_panel.c");
const SAVE = part("save_panel.c");

describe("the panel table is taken over in one order", () => {
	test("the takeover assigns the panel before it clears the path table", () => {
		const at = PANELS.indexOf("static void panel_take_over(");
		expect(at).toBeGreaterThan(-1);
		const body = PANELS.slice(at, PANELS.indexOf("\n}", at));
		const pointer = body.indexOf("panel_sheet_panel = panel;");
		const paths = body.indexOf("panel_paths_used = 0;");
		expect(pointer).toBeGreaterThan(-1);
		expect(paths).toBeGreaterThan(pointer);
		// The busy flag has to be live before the clear, or a second request passes the check in
		// the window this function exists to close.
		expect(body.indexOf("panel_sheet_done = 0;")).toBeLessThan(paths);
	});

	test("no request path resets the table before taking it over", () => {
		for (const source of [OPEN, SAVE]) {
			expect(source).not.toContain("panel_reset()");
			expect(source).toContain("panel_take_over(panel,");
		}
	});

	test("both panel kinds still mark which class the live sheet is", () => {
		expect(OPEN).toContain("panel_take_over(panel, 0);");
		expect(SAVE).toContain("panel_take_over(panel, 1);");
	});
});
