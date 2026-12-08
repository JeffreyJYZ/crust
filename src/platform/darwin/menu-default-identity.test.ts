/**
 * `menu.isDefault` used to infer identity from "two roots, first titled after the app", so a page
 * that rebuilt the bar with that shape, and removed ⌘C/⌘V/⌘Q, could answer true. The bar crust
 * installs is now marked on the NSMenu itself at install time, and the readback compares identity;
 * this pins both halves and that startup no longer loads the menu unit to do the marking.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string): string => readFileSync(join(import.meta.dir, file), "utf8");

describe("isDefault identity", () => {
	test("the C readback compares the live menu's pointer, not its shape", () => {
		const source = read("shim/menu_read.c");
		const body = source.slice(source.indexOf("int menu_api_is_default("));
		expect(body).toContain("objc_getAssociatedObject(main_menu");
		expect(body).not.toContain("menu_read_total(main_menu) != 2");
	});

	test("the install marks the default bar, and appkit never loads the menu unit for it", () => {
		const install = read("shim/menu.c");
		const appkit = read("appkit.ts");
		const adapter = read("menu-api.ts");
expect(install).toContain("menu_mark_default(main_menu)");
		expect(appkit).not.toContain("menuUnit");
		expect(adapter).toContain("unit().symbols.menu_api_mark_default()");
		const showContext = adapter.slice(
			adapter.indexOf("showContext("),
			adapter.indexOf("reset("),
		);
		expect(showContext).not.toContain("menu_api_mark_default");
	});

	test("the shim and the menu unit agree on the marker key", () => {
		const key = "crustDefaultMenuBar";
		expect(read("shim/menu_mark.c")).toContain(key);
		expect(read("shim/menu_prelude.c")).toContain(key);
	});
});
