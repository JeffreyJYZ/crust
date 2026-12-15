/**
 * The startup/default menu builder creates every NSMenu, NSMenuItem and NSString with alloc/init,
 * so each is a +1 the caller owns. AppKit retains a menu item when it is added and a submenu when
 * it is attached, and the default root when setMainMenu: installs it. This compiles the REAL
 * builder against a stub Objective-C runtime and reads the product's own ownership counters:
 * no AppKit window, no focus, no screenshot. Live AppKit leak proof still needs a macOS CI probe.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compileAuditUnit } from "./shim-audit-harness";

/** The builder normally shares prelude.c and webview.c; in this unit the stub supplies those. */
const GLUE = `#define SHIM_MARK_MENU_INSTALL_ENTERED 11
#define SHIM_MARK_MENU_INSTALLED 12
typedef void *obj_t;
static void shim_startup_set(int index) { (void)index; }
long long shim_cstr_len(const char *p) { return p ? (long long)strlen(p) : 0; }
`;

const patch = (name: string, source: string): string =>
	name === "menu.c" ? `${GLUE}\n${source}` : source;

const DRIVER = `
int menu_build_drive(void) {
	(void)shim_menu_install("AuditApp");
	return 1;
}
`;

const source = readFileSync(join(import.meta.dir, "shim", "menu.c"), "utf8");

describe("the default-menu builder balances every +1 it hands to AppKit", () => {
	test("the owned constructors and their release sites are present in the builder", () => {
		expect(source).toContain("crust_own(title)");
		expect(source).toContain("crust_own(menu)");
		expect(source).toContain("crust_own(row)");
		expect(source).toContain("crust_release(equivalent)");
		expect(source).toContain("crust_release(main_menu)");
		expect(source).toContain("crust_release(app_menu)");
		expect(source).toContain("crust_release(edit_menu)");
	});

	test("one install records 33 owned objects and releases all 33", () => {
		const unit = compileAuditUnit(["menu.c", "menu-readback.c"], DRIVER, ["menu_build_drive"], patch);
		expect(Number(unit.menu_build_drive?.())).toBe(1);
		expect(Number(unit.shim_audit_balance?.())).toBe(0);
		expect(Number(unit.shim_audit_events?.())).toBe(33);
	});
});
