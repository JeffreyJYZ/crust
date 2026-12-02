/**
 * Wave-4 Windows native items. The COM handler helper is compiled against a fake vtable runtime on
 * macOS: no WebView2, no Win32, no GUI. It proves that two create attempts get different handler
 * objects, that a late callback cannot overwrite the current result, and that abandoning an attempt
 * drops only its own reference. The three source-scan assertions cover the call sites that need a
 * real controller, preview handler or comdlg32 to exercise.
 */

import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readShimPart, readShimSource } from "./shim-source.ts";

// No headers: the Windows runner's TinyCC has no system include path, so `<string.h>` failed to
// compile there and the assertions below never ran. This stub makes no libc call at all — the
// vtable arithmetic and the refcounts are plain C — so the include was never needed; the two
// source-scan tests in this file compile nothing.
const STUB = `
typedef void *shim_h;
typedef long long shim_i64;
typedef unsigned long long shim_u64;
typedef unsigned short shim_wchar;
#define SHIM_THREAD_ENV_CALLBACK 2
#define SHIM_THREAD_CTRL_CALLBACK 4
#define SHIM_SLOT_IUNKNOWN_ADDREF 1
#define SHIM_IUNKNOWN_RELEASE_SLOT 2
#define SHIM_SLOT_ENV_CREATE_CONTROLLER 3
#define SHIM_SLOT_CONTROLLER_PUT_BOUNDS 6
#define SHIM_SLOT_CONTROLLER_PUT_VISIBLE 4
#define SHIM_SLOT_CONTROLLER_CLOSE 24
#define SHIM_SLOT_CONTROLLER_WEBVIEW 25
#define SHIM_SLOT_WEBVIEW_GET_SOURCE 4
#define SHIM_SLOT_WEBVIEW_NAVIGATE 5
#define SHIM_SLOT_WEBVIEW_NAVIGATE_TO_STRING 6
static void *fake_vtbl[8];
static int addrefs, releases, deferred;
static unsigned long long (*GetTickCount64)(void);
void Sleep(unsigned long ms) { (void)ms; }
int shim_pump(void) { return 0; }
void shim_note_thread(int step) { (void)step; }
void shim_controller_from_callback(void *env) { (void)env; deferred++; }
void **shim_object_vtbl(void *obj) { return obj ? *(void ***)obj : 0; }
int shim_slot_ok(void **vt, int slot) { return vt && vt[slot] ? 1 : 0; }

typedef struct { void **vtbl; long refs; } fake_obj;
unsigned int fake_addref(void *obj) {
	addrefs++;
	return (unsigned int)++((fake_obj *)obj)->refs;
}
unsigned int fake_release(void *obj) {
	releases++;
	return (unsigned int)--((fake_obj *)obj)->refs;
}
`;

const DRIVER = `
int test_wave4(void) {
	fake_obj firstObj, secondObj;
	fake_vtbl[SHIM_SLOT_IUNKNOWN_ADDREF] = (void *)fake_addref;
	fake_vtbl[SHIM_IUNKNOWN_RELEASE_SLOT] = (void *)fake_release;
	firstObj.vtbl = fake_vtbl; firstObj.refs = 0;
	secondObj.vtbl = fake_vtbl; secondObj.refs = 0;
	handler_reap();
	handler_renew(&g_env_active, SHIM_THREAD_ENV_CALLBACK);
	shim_handler *first = g_env_active;
	handler_renew(&g_env_active, SHIM_THREAD_ENV_CALLBACK);
	shim_handler *second = g_env_active;
	if (!first || !second || first == second || !first->detached) return -1;
	/* The newer attempt completes; the older one's callback arrives afterwards. */
	((shim_i64 (*)(void *, int, void *))second->vtbl[3])(second, 0, &secondObj);
	((shim_i64 (*)(void *, int, void *))first->vtbl[3])(first, 0, &firstObj);
	if (g_env_active != second || g_env_active->result != &secondObj) return -2;
	if (deferred != 1) return -3; /* only the current env defers; the stale one must not */
	if (addrefs != 2 || releases != 1) return -4; /* the abandoned object dropped its own ref */
	/* A timed-out attempt drops only its own result and stops being current. */
	handler_park_slot(&g_env_active);
	if (g_env_active != 0 || releases != 2 || second->result != 0) return -5;
	if (wv2_addref(&secondObj) < 1 || wv2_release(&secondObj) < 0) return -6;
	return 100;
}
`;

function compile(body: string, symbol: string): number {
	const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-wave4-com-${hash}.c`);
	if (!existsSync(path)) writeFileSync(path, body);
	const lib = cc({
		source: path,
		symbols: { [symbol]: { args: [], returns: FFIType.i32 } },
	});
	return Number((lib.symbols as Record<string, () => number>)[symbol]?.() ?? -99999);
}

describe("per-attempt COM handler identity", () => {
	test("a late callback and a timeout cannot change the newer attempt", () => {
		const parts = ["30_com.c", "34_slots.c", "35_handler_pool.c"]
			.map((name) => readShimPart(name))
			.join("\n");
		expect(compile(`${STUB}\n${parts}\n${DRIVER}`, "test_wave4")).toBe(100);
	});
});

describe("the call sites use the owned references", () => {
	test("close releases the controller and the webview; reuse releases the old pair", () => {
		const webview = readShimPart("42_webview.c");
		const close = webview.slice(webview.indexOf("void shim_webview_close(shim_h hwnd) {"));
		expect(close).toContain("wv2_controller_close(ctrl)");
		expect(close).toContain("wv2_release(ctrl)");
		expect(close).toContain("wv2_release(web)");
		const bind = webview.slice(webview.indexOf("int shim_webview_bind(shim_h hwnd) {"));
		expect(bind).toContain("wv2_release(oldCtrl)");
		expect(bind).toContain("wv2_release(oldWeb)");
		expect(bind).toContain("wv2_addref(ctrl)");
		expect(bind).toContain("wv2_addref(web)");
	});

	test("preview resize reports a rejected SetRect", () => {
		const size = readShimPart("54_preview.c");
		expect(size).toContain("static int preview_set_rect(void *handler, int *rect);");
		expect(size).toContain("return preview_set_rect(g_preview_handler, rect) >= 0;");
		const init = readShimPart("55_preview_init.c");
		const start = init.indexOf("static int preview_set_rect(void *handler, int *rect) {");
		// Only `preview_set_rect`'s own body: `preview_attach` below it answers the +2 status
		// deliberately, because `show` is the caller that reads that status.
		const rect = init.slice(start, init.indexOf("\n}", start));
		expect(rect).toContain("preview_failed_at(SHIM_PREVIEW_STEP_SET_RECT");
		// `preview_failed_at` answers the +2 "preview failed" status, which `shim_preview_size`'s
		// `>= 0` test would read as success, so both refusal arms answer the negative HRESULT and
		// record the step beside it (C2: a `-1` is fine only if nothing reads the HRESULT).
		expect(rect).not.toContain("return preview_failed_at(");
		expect(rect).toContain("return SHIM_E_NOINTERFACE;");
		expect(rect).toContain("return hr;");
	});

	test("a multi-select that dropped a member answers the truncation sentinel", () => {
		const paths = readShimPart("48_dialog_paths.c");
		expect(paths).toContain("g_dlg_truncated = 1;");
		// More selected names than the table holds must not be a survivor count.
		expect(paths).toContain("if (n >= SHIM_DIALOG_MAX) {");
		const calls = readShimPart("49_dialog.c");
		expect(calls).toContain(
			"int shim_dialog_count(void) { return g_dlg_truncated ? -1 : g_dlg_count; }",
		);
	});

	test("a truncated dialog path is an error, not a short answer", () => {
		const paths = readShimPart("48_dialog_paths.c");
		expect(paths).toContain("int shim_dialog_utf8(");
		expect(paths).toContain("g_dlg_error = 5; // path too long for the answer buffer");
		expect(paths).toContain("if (truncated) {");
		expect(paths).not.toContain("else dst[n - 1 < cap ? n - 1 : cap - 1] = 0;");
		expect(readShimSource()).toContain("#define SHIM_IUNKNOWN_RELEASE_SLOT 2");
	});
});
