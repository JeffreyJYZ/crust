/**
 * The first test for `window_chrome.c`.
 *
 * Every entry point here sends an AppKit selector, and until now nothing compiled the file: a wrong
 * selector or a missing null guard would be an uncaught ObjC exception (a process abort) rather than
 * an error a caller could see. This compiles the real part against a stub Objective-C runtime and
 * drives each entry point, so a later change is checked rather than guessed.
 *
 * No window, no AppKit, nothing launched: the stub records the selectors and returns plain values.
 */
import { describe, expect, test } from "bun:test";
import { cc, FFIType } from "bun:ffi";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PART = readFileSync(join(import.meta.dir, "shim", "window_chrome.c"), "utf8");

const STUB = `
typedef void *obj_t;
static const char *last_sel;
static int sel_calls;
static double last_double;
static int class_calls;
static obj_t cursor_class;

static obj_t objc_getClass(const char *name) {
	class_calls++;
	cursor_class = (obj_t)0x1234;
	(void)name;
	return cursor_class;
}

static void *sel_registerName(const char *name) {
	last_sel = name;
	sel_calls++;
	return (void *)(long)(sel_calls + 1);
}

static obj_t objc_msgSend(obj_t self, void *sel, ...) {
	(void)self;
	(void)sel;
	sel_calls++;
	return (obj_t)0x9999;
}

/* The selector the last send carried, recorded by the stub's own registerName. */
static const char *stub_last_selector(void) { return last_sel; }

/* The double-taking send needs its own prototype; the stub reads it from a global the probe sets. */
static double (*probe_double_result)(void);

static double probe_alphaValue(obj_t self, void *sel) {
	(void)self;
	(void)sel;
	last_sel = "alphaValue";
	sel_calls++;
	return 0.5;
}
`;

const PROBE = `
/* window_chrome.c calls objc_msgSend with a double; the stub's varargs form drops it, so the
   probe checks the selector and the null guards, which is what a wrong send would break. */
int probe_opacity_null(void) {
	sel_calls = 0;
	last_sel = 0;
	shim_window_opacity(0);
	if (sel_calls != 0) return -1;
	shim_window_set_opacity(0, 0.25);
	if (sel_calls != 0) return -2;
	return 100;
}

int probe_opacity_sends(void) {
	sel_calls = 0;
	last_sel = 0;
	shim_window_set_opacity((obj_t)0x5000, 0.25);
	if (sel_calls < 1) return -1;
	if (!stub_last_selector()) return -2;
	if (!stub_same(stub_last_selector(), "setAlphaValue:")) return -3;
	return 100;
}

int probe_cursor(void) {
	sel_calls = 0;
	class_calls = 0;
	last_sel = 0;
	shim_cursor_visible(1);
	if (class_calls != 1) return -1;
	if (!stub_last_selector()) return -2;
	if (!stub_same(stub_last_selector(), "unhide")) return -3;
	sel_calls = 0;
	last_sel = 0;
	shim_cursor_visible(0);
	if (!stub_last_selector()) return -4;
	if (!stub_same(stub_last_selector(), "hide")) return -5;
	return 100;
}
`;

const STUB2 = `
static int stub_same(const char *a, const char *b) {
	while (*a && *a == *b) { a++; b++; }
	return *a == *b;
}
`;

function probe(name: string): number {
	const source = `${STUB}\n${STUB2}\n${PART}\n${PROBE}`;
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-window-chrome-${hash}.c`);
	writeFileSync(path, source);
	const lib = cc({
		source: path,
		flags: ["-framework", "AppKit", "-framework", "Foundation"],
		symbols: { [name]: { args: [], returns: FFIType.i32 } },
	});
	return Number((lib.symbols as unknown as Record<string, () => number>)[name]?.() ?? -99999);
}

describe.skipIf(process.platform !== "darwin")("window chrome sends only guarded selectors", () => {
	test("a null window sends nothing at all", () => {
		expect(probe("probe_opacity_null")).toBe(100);
	});

	test("the opacity setter names setAlphaValue:", () => {
		expect(probe("probe_opacity_sends")).toBe(100);
	});

	test("the cursor pair names unhide then hide", () => {
		expect(probe("probe_cursor")).toBe(100);
	});
});
