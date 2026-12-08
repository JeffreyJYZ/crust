/**
 * `menu.isDefault` used to infer identity from "two roots, first titled after the app", so a page
 * that rebuilt the bar with that shape, and removed ⌘C/⌘V/⌘Q, could answer true. The bar crust
 * installs is now recorded at the install site and the unit compares identity against it; this
 * pins both halves, and that launch never loads the menu unit to do the marking.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string): string => readFileSync(join(import.meta.dir, file), "utf8");

describe("isDefault identity", () => {
	test("the C readback compares the live menu's pointer, not its shape", () => {
		const source = read("shim/menu_read.c");
		const body = source.slice(source.indexOf("int menu_api_is_default("));
		expect(body).toContain("main_menu == menu_default_bar");
		expect(body).not.toContain("menu_read_total(main_menu) != 2");
	});

	test("appkit records the installed bar and never loads the menu unit", () => {
		const appkit = read("appkit.ts");
		expect(appkit).toContain("recordDefaultBar(liveMainMenu(app))");
		expect(appkit).not.toContain("menuUnit");
	});

	test("the adapter marks only the recorded bar, and reset records before marking", () => {
		const adapter = read("menu-api.ts");
		expect(adapter).toContain("live === defaultBar()");
		const reset = adapter.slice(adapter.indexOf("reset("), adapter.indexOf("read:"));
		const recorded = reset.indexOf("recordDefaultBar(liveMainMenu())");
		expect(recorded).toBeGreaterThan(-1);
		expect(recorded).toBeLessThan(reset.indexOf("menu_api_mark_default()"));
		const showContext = adapter.slice(
			adapter.indexOf("showContext("),
			adapter.indexOf("reset("),
		);
		expect(showContext).not.toContain("menu_api_mark_default");
	});

	test("only the live main menu read tolerates a nil pointer", () => {
		// No bar yet is a real answer, and bun:ffi returns a nil pointer as null, which
		// ptrValue refuses; every other send keeps the strict check.
		expect(read("menu-default.ts")).toContain('S.p0Or0(target, "mainMenu")');
	});
});
