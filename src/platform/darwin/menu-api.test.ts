/**
 * The C unit behind `crust:menu` compiles, links AppKit and exports exactly what the adapter calls. Nothing here builds or opens a menu: `begin` answers 0 until a click target exists, and that refusal is the whole native proof a suite can make without a human.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { darwinMenuAdapter, menuUnit } from "./menu-api.ts";
import { unitOrigins } from "./native-unit.ts";

const SYMBOLS = [
	"menu_api_begin",
	"menu_api_close",
	"menu_api_install",
	"menu_api_is_default",
	"menu_api_item",
	"menu_api_mark_default",
	"menu_api_popup",
	"menu_api_read",
	"menu_api_read_enabled",
	"menu_api_read_has_submenu",
	"menu_api_read_key",
	"menu_api_read_mask",
	"menu_api_read_parent",
	"menu_api_read_title",
	"menu_api_separator",
	"menu_api_submenu",
	"menu_api_tag",
	"menu_api_target",
	"shim_audit_balance",
	"shim_audit_bump",
	"shim_audit_events",
	"shim_audit_reset",
];

describe("menu_api.c with menu_read.c and menu_context.c", () => {
	test("compile through cc() as one unit and export every symbol the adapter binds", () => {
		expect(Object.keys(menuUnit().symbols).sort()).toEqual(SYMBOLS);
	});

	test("a null sender and a missing window are refused, never crash", () => {
		const { symbols } = menuUnit();
		expect(Number(symbols.menu_api_tag(0))).toBe(-1);
		expect(Number(symbols.menu_api_popup(0, 0))).toBe(0);
		expect(Number(symbols.menu_api_close())).toBe(0);
		// `begin` and `install` are not asserted here: a bar another file in this same
		// process built leaves the click target installed, so their refusal is not a
		// fresh-process fact. `menu-readback.test.ts` proves both positively instead.
	});

	test("a row index no read produced answers empty, never a stale row", () => {
		const { symbols } = menuUnit();
		expect(String(symbols.menu_api_read_title(-1))).toBe("");
		expect(String(symbols.menu_api_read_key(99))).toBe("");
		expect(Number(symbols.menu_api_read_parent(-1))).toBe(-2);
		expect(Number(symbols.menu_api_read_mask(99))).toBe(-1);
		expect(Number(symbols.menu_api_is_default(0, 0))).toBe(0);
	});

	test("building the adapter resolves the unit on first use, not at construction", () => {
		// A fresh process is the only place "not loaded yet" is observable: this suite
		// shares one process, so an in-process check could see another file's load.
		const script = [
			'import { darwinMenuAdapter } from "./src/platform/darwin/menu-api.ts";',
			'import { unitOrigins } from "./src/platform/darwin/native-unit.ts";',
			"darwinMenuAdapter();",
			'console.log(unitOrigins().menu === undefined ? "lazy" : "loaded");',
		].join("\n");
		const run = Bun.spawnSync([process.execPath, "-e", script], {
			cwd: join(import.meta.dir, "../../.."),
		});
		expect(run.stdout.toString().trim(), run.stderr.toString()).toBe("lazy");
	});

	test("a second adapter reuses the loaded unit instead of compiling another", () => {
		const first = darwinMenuAdapter();
		first.isDefault?.();
		const loaded = unitOrigins().menu;
		expect(loaded).toBeDefined();
		const second = darwinMenuAdapter();
		second.isDefault?.();
		// A reload writes a fresh origin record; identity proves loadUnit never ran again,
		// which is what keeps a duplicate objc_allocateClassPair from answering nil.
		expect(unitOrigins().menu).toBe(loaded);
	});
});
