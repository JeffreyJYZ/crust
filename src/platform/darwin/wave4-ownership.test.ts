/**
 * Wave-4 macOS ownership fixes, driven against the stub ObjC runtime from the ownership harness.
 * Each driver calls the real C function and counts `-release` sends; a +1 object with no drop is a
 * leak bounded by call count. No AppKit, no window, no focus, no screenshot.
 */

import { describe, expect, test } from "bun:test";

import { probeWith, STUB, STUB_CLASS_NAMED } from "./ownership-harness.ts";

/** Selectors/classes the units declare but the shared stub does not define. */
const STUB_WAVE4 = `${STUB}
void *NSPasteboardTypeString = (void *)55;
void *__CFStringMakeConstantString(const char *s) { (void)s; return (void *)77; }
void *class_getInstanceMethod(void *cls, void *sel) { (void)cls; (void)sel; return (void *)1; }
void objc_setAssociatedObject(void *obj, const void *key, void *value, unsigned long policy) {
	(void)obj; (void)key; (void)value; (void)policy;
}
void *objc_getAssociatedObject(void *obj, const void *key) { (void)obj; (void)key; return 0; }
long long shim_cstr_len(const char *p) { long long n = 0; while (p[n]) n++; return n; }
`;

/** preview.c declares its own pv_imp-typed class_addMethod, so it needs a matching standalone stub. */
const STUB_PREVIEW = `
#include <string.h>
static const char *sel_names[128];
static int sel_count, release_calls;
void *objc_getClass(const char *name) { (void)name; return (void *)1; }
void *sel_registerName(const char *name) {
	int i;
	for (i = 0; i < sel_count; i++) if (!strcmp(sel_names[i], name)) return (void *)(long)(i + 1);
	sel_names[sel_count] = name;
	return (void *)(long)(++sel_count);
}
void *objc_msgSend(void *self, void *sel, ...) {
	long id = (long)sel;
	const char *name = id > 0 && id <= sel_count ? sel_names[id - 1] : "";
	(void)self;
	if (!strcmp(name, "release")) { release_calls++; return 0; }
	return (void *)1000;
}
void *class_getInstanceMethod(void *cls, void *sel) { (void)cls; (void)sel; return (void *)1; }
void *class_getInstanceVariable(void *cls, const char *name) { (void)cls; (void)name; return 0; }
long ivar_getOffset(void *ivar) { (void)ivar; return 0; }
void *objc_allocateClassPair(void *s, const char *n, unsigned long e) { (void)s; (void)n; (void)e; return (void *)2; }
void objc_registerClassPair(void *cls) { (void)cls; }
int class_addMethod(void *cls, void *sel, void (*imp)(void), const char *types) {
	(void)cls; (void)sel; (void)imp; (void)types; return 1;
}
int class_addIvar(void *cls, const char *n, unsigned long s, unsigned char a, const char *t) {
	(void)cls; (void)n; (void)s; (void)a; (void)t; return 1;
}
`;

function releases(parts: string[], driver: string, stub = STUB_WAVE4): number {
	return probeWith(stub, parts, driver, "test_wave4");
}

describe("the opener drops the string it builds on every entry point", () => {
	const driver = `
int test_wave4(void) {
	release_calls = 0;
	crust_opener_open_path("/tmp/a", 6);
	crust_opener_open_url("mailto:a@b", 10);
	crust_opener_reveal("/tmp/a", 6);
	return release_calls;
}
`;
	test("open path, open URL and reveal each release one NSString", () => {
		expect(releases(["opener.c"], driver)).toBe(3);
	});
});

describe("the clipboard drops the string the pasteboard copied", () => {
	const driver = `
int test_wave4(void) {
	release_calls = 0;
	shim_clipboard_write("hello", 5);
	return release_calls;
}
`;
	test("one write releases one NSString", () => {
		expect(releases(["clipboard.c"], driver)).toBe(1);
	});
});

describe("the dock drops the badge label", () => {
	const driver = `
int test_wave4(void) {
	release_calls = 0;
	crust_dock_set_badge("7", 1);
	return release_calls;
}
`;
	test("one badge set releases one NSString", () => {
		expect(releases(["dock.c"], driver)).toBe(1);
	});
});

describe("the file panels drop every string they hand to a setter or array", () => {
	const types = `
int test_wave4(void) {
	release_calls = 0;
	panel_set_file_types("NSOpenPanel", (void *)9, "txt,md");
	return release_calls;
}
`;
	test("two extensions release two strings", () => {
		expect(releases(["prelude.c", "panels.c"], types)).toBe(2);
	});

	const titles = `
int test_wave4(void) {
	release_calls = 0;
	shim_open_panel("Pick", "", 0, 0, 1);
	panel_sheet_done = 1; // the first panel is answered before the next request starts
	shim_save_panel("Save", "name.txt", "", 1);
	return release_calls;
}
`;
	test("open title plus save title and name release three strings", () => {
		expect(
			releases(
				["prelude.c", "panels.c", "sheet_block.c", "open_panel.c", "save_panel.c"],
				titles,
			),
		).toBe(3);
	});
});

describe("QuickLook drops the path string after the URL factory", () => {
	const driver = `
int test_wave4(void) {
	release_calls = 0;
	pv_file_url("/tmp/a");
	return release_calls;
}
`;
	test("one file URL releases one NSString", () => {
		expect(releases(["preview.c"], driver, STUB_PREVIEW)).toBe(1);
	});
});

describe("the browser load drops the URL text after the NSURL factory", () => {
	const driver = `
int test_wave4(void) {
	release_calls = 0;
	shim_webview_load((void *)9, "https://example.test/");
	return release_calls;
}
`;
	test("one load releases one NSString", () => {
		// webview.c defines shim_cstr_len, so the shared stub must not define it again.
		const stub = STUB_WAVE4.replace(/long long shim_cstr_len[^\n]*\n/, "");
		expect(releases(["prelude.c", "webview.c"], driver, stub)).toBe(1);
	});
});

describe("navigation drops both alloc/init objects in loadUrl", () => {
	const driver = `
int test_wave4(void) {
	release_calls = 0;
	crust_nav_load_url((void *)9, "https://example.test/", 21);
	return release_calls;
}
`;
	test("one successful load releases text and request", () => {
		expect(
			releases(["navigation.c", "navigation_policy.c", "navigation_state.c"], driver),
		).toBe(2);
	});
});

describe("the browser UI delegate disposes a class whose selector could not be added", () => {
	const driver = `
int test_wave4(void) {
	for (int at = 1; at <= 2; at++) {
		dispose_calls = 0; allocate_calls = 0; add_calls = 0; class_live = 0; fail_add_at = at;
		if (br_delegate_class() != 0) return -10 - at;
		if (dispose_calls != 1 || allocate_calls != 1) return -20 - at;
		if (!br_delegate_class()) return -30 - at;
		if (dispose_calls != 1 || allocate_calls != 2) return -40 - at;
	}
	return 100;
}
`;
	test("both failed selectors free the name and a retry rebuilds the class", () => {
		expect(
			probeWith(STUB_CLASS_NAMED, ["browser.c", "browser_ui.c"], driver, "test_wave4"),
		).toBe(100);
	});
});
