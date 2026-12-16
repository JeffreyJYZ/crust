/**
 * The state the Bun thread and the tray worker share: the owner window, the menu labels and the
 * pending click. Every claim is a read of the shipped C parts on macOS; the Windows CI checks named
 * in `tray-menu-thread.test.ts` are what prove the runtime behaviour.
 */
import { describe, expect, test } from "bun:test";
import { body, CODE, LOAD, NOTIFY, TRAY, WORKER } from "./tray-source-probe.ts";

const DESTROY = body(TRAY, "int shim_tray_destroy(");
const WORKER_PROC = body(WORKER, "shim_i64 shim_worker_proc(");
const WORKER_OPEN = body(WORKER, "static void shim_worker_open_menu(void) {");
const WORKER_STOP = body(WORKER, "void shim_worker_stop(void) {");
const WORKER_MAIN = body(WORKER, "unsigned long shim_worker_main(void *param) {");
const WORKER_ENSURE = body(WORKER, "void shim_worker_ensure(void) {");

describe("shared state across the two threads", () => {
	test("the worker snapshots the owner under the click lock before the modal call", () => {
		const locked = WORKER_OPEN.indexOf("EnterCriticalSection(g_click_lock);");
		const owner = WORKER_OPEN.indexOf("shim_h owner = g_worker_hwnd;");
		const unlocked = WORKER_OPEN.indexOf("LeaveCriticalSection(g_click_lock);");
		const foreground = WORKER_OPEN.indexOf("SetForegroundWindow(owner);");
		expect(locked).toBeGreaterThanOrEqual(0);
		expect(owner).toBeGreaterThan(locked);
		expect(unlocked).toBeGreaterThan(owner);
		expect(foreground).toBeGreaterThan(unlocked);
	});

	test("the worker snapshots labels under a lock before appending them", () => {
		const locked = WORKER_OPEN.indexOf("EnterCriticalSection(g_menu_lock);");
		const copied = WORKER_OPEN.indexOf("snap[SHIM_TRAY_MAX][SHIM_LABEL_MAX]");
		const unlocked = WORKER_OPEN.indexOf("LeaveCriticalSection(g_menu_lock);");
		const appended = WORKER_OPEN.indexOf("AppendMenuW(");
		expect(locked).toBeGreaterThanOrEqual(0);
		expect(copied).toBeGreaterThan(locked);
		expect(unlocked).toBeGreaterThan(copied);
		expect(appended).toBeGreaterThan(unlocked);
		expect(WORKER_OPEN).not.toContain(
			"AppendMenuW(menu, SHIM_MF_STRING, (unsigned long long)(i + 1), g_labels[i])",
		);
		expect(TRAY).toContain("EnterCriticalSection(g_menu_lock);");
	});

	test("publishes the shown menu's generation with the click as one locked pair", () => {
		const gen = WORKER_OPEN.indexOf("int gen = g_menu_generation;");
		const publish = WORKER_OPEN.indexOf("g_click_generation = gen;");
		expect(gen).toBeGreaterThanOrEqual(0);
		expect(publish).toBeGreaterThan(gen);
		expect(WORKER_OPEN).toContain("EnterCriticalSection(g_click_lock);");
		expect(WORKER_OPEN).toContain("shim_h current = g_worker_hwnd;");
		expect(WORKER_OPEN).toContain("if (g_worker_live && current == owner) {");
		expect(CODE).toContain("g_menu_generation++;");
		expect(NOTIFY).toContain("shim_tray_click_generation(void)");
		expect(NOTIFY).toContain("shim_tray_click(void)");
	});

	test("clears both click slots in one critical section", () => {
		const click = body(NOTIFY, "int shim_tray_click(void) {");
		expect(click).toContain("if (g_lock_ready) EnterCriticalSection(g_click_lock);");
		expect(click).toContain("g_click = -1;");
		expect(click).toContain("g_click_generation = -1;");
		expect(click).toContain("if (g_lock_ready) LeaveCriticalSection(g_click_lock);");
	});
});

describe("teardown", () => {
	test("posts a stop, waits for nothing, and lets the worker close its own window", () => {
		expect(DESTROY).toContain("shim_worker_stop();");
		expect(WORKER_STOP).toContain("PostMessageW(hwnd, SHIM_WM_STOP, 0, 0);");
		expect(WORKER).toContain("DestroyWindow(hwnd);");
		expect(CODE).not.toContain("WaitForSingleObject");
	});

	test("an exiting worker clears only the state it still owns", () => {
		expect(LOAD).toContain("static int g_worker_token;");
		expect(WORKER_MAIN).toContain("int token = (int)(unsigned long long)param;");
		expect(WORKER_MAIN).toContain("int owns = g_worker_token == token;");
		expect(WORKER_MAIN).toContain("if (owns) g_worker_hwnd = hwnd;");
		expect(WORKER_MAIN).toContain("if (!owns) {");
		expect(WORKER_MAIN).toContain("if (g_worker_token == token) g_worker_live = 0;");
		const exit = WORKER_MAIN.slice(WORKER_MAIN.lastIndexOf("DestroyWindow(hwnd);"));
		expect(exit).toContain("if (g_worker_token == token) {");
		expect(exit).toContain("g_worker_hwnd = 0;");
		expect(exit).toContain("g_worker_live = 0;");
	});

	test("a replacement gets a fresh token and identity gates use the window, not a global", () => {
		expect(WORKER_ENSURE).toContain("int token = ++g_worker_token;");
		expect(WORKER_ENSURE).toContain("(void *)(unsigned long long)token");
		expect(WORKER_ENSURE).toContain("if (g_worker_token == token) g_worker_live = 0;");
		expect(CODE).not.toContain("s_worker_token");
		expect(WORKER_PROC).toContain("shim_h owner = g_worker_hwnd;");
		expect(WORKER_PROC).toContain("if (hwnd != owner) return 0;");
		expect(WORKER_PROC).not.toContain("g_worker_token");
		expect(WORKER_OPEN).not.toContain("g_worker_token");
		const stop = WORKER_PROC.indexOf("if (msg == SHIM_WM_STOP) {");
		const gate = WORKER_PROC.indexOf("if (hwnd != owner) return 0;");
		expect(stop).toBeGreaterThanOrEqual(0);
		expect(gate).toBeGreaterThan(stop);
	});

	test("only OPEN_MENU is identity-gated; all other messages reach DefWindowProcW", () => {
		const open = WORKER_PROC.indexOf("if (msg == SHIM_WM_OPEN_MENU) {");
		const gate = WORKER_PROC.indexOf("if (hwnd != owner) return 0;");
		const def = WORKER_PROC.indexOf("return DefWindowProcW(hwnd, msg, wp, lp);");
		expect(open).toBeGreaterThanOrEqual(0);
		expect(gate).toBeGreaterThan(open);
		expect(def).toBeGreaterThan(gate);
		// WM_NCCREATE arrives inside CreateWindowExW, before g_worker_hwnd is set, so no gate may
		// sit before the private branch. The fallback is the last statement of the procedure.
		expect(WORKER_PROC.slice(0, open)).not.toContain("hwnd !=");
		expect(WORKER_PROC.slice(open, def)).toContain("if (hwnd != owner) return 0;");
		const fallback = "return DefWindowProcW(hwnd, msg, wp, lp);";
		expect(WORKER_PROC.slice(def, def + fallback.length)).toBe(fallback);
		expect(WORKER_PROC.slice(def + fallback.length).trim()).toBe("}");
	});
});
