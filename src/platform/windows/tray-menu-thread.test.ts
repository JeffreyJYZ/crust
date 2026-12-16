/**
 * Why the tray popup moved off Bun's thread, and what is proven here.
 *
 * `TrackPopupMenu` runs a modal loop until the human picks a row or dismisses the menu. The old
 * `shim_tray_proc` called it inline, so that loop ran inside the app's `shim_pump` slice on Bun's
 * thread: page timers, the bridge and the next pump tick all stopped for as long as the menu was up.
 * The main procedure now only posts to a worker window; the worker owns the popup and its own queue.
 *
 * Nothing here runs Win32. These are read-from-source claims on macOS, plus the existing fake-driven
 * adapter tests. Native behaviour must be proved in a Windows CI job, on a build with this change:
 *   - open the menu, then assert pump ticks and a bridge invoke advance while the menu is still up;
 *   - click a row and assert exactly one `tray:click` with that index on the next poll;
 *   - send a second right-click while the menu is open and assert only one popup is tracked;
 *   - assert outside-click dismissal still works through SetForegroundWindow / WM_NULL;
 *   - call tray.destroy during an open menu and assert it returns promptly with no crash;
 *   - replace labels during an open menu and assert no torn or stale row is shown.
 * The unfixed build fails the first and second checks: ticks stop while TrackPopupMenu is modal.
 */
import { describe, expect, test } from "bun:test";
import { NOTIFY_TRAY_PREFLIGHT } from "./notify-tray-ffi.ts";
import {
	NOTIFY_TRAY_PART_NAMES,
	NOTIFY_TRAY_PART_PATHS,
	NOTIFY_TRAY_PARTS,
} from "./notify-tray-source.ts";
import { body, CODE, TRAY, WORKER } from "./tray-source-probe.ts";

const MAIN_PROC = body(TRAY, "shim_i64 shim_tray_proc(");
const WORKER_PROC = body(WORKER, "shim_i64 shim_worker_proc(");
const WORKER_OPEN = body(WORKER, "static void shim_worker_open_menu(void) {");

describe("the main window procedure", () => {
	test("posts an open-menu message and never tracks a popup itself", () => {
		expect(MAIN_PROC).toContain("SHIM_WM_TRAY");
		expect(MAIN_PROC).toContain("PostMessageW(worker, SHIM_WM_OPEN_MENU, 0, 0);");
		expect(MAIN_PROC).not.toContain("TrackPopupMenu");
		expect(MAIN_PROC).not.toContain("shim_tray_menu_open");
		expect(CODE).not.toContain("shim_tray_menu_open");
	});

	test("does not post before a worker window exists", () => {
		expect(MAIN_PROC).toContain("shim_h worker = g_worker_hwnd;");
		expect(MAIN_PROC).toContain("if (worker) PostMessageW");
	});
});

describe("the worker part", () => {
	test("is compiled and every Win32 call it needs is classified", () => {
		expect(NOTIFY_TRAY_PART_NAMES).toContain("62b_tray_thread.c");
		expect(NOTIFY_TRAY_PART_PATHS).toContain("src/platform/windows/shim/62b_tray_thread.c");
		expect(NOTIFY_TRAY_PARTS).toHaveLength(5);
		const bound = [...CODE.matchAll(/^\tSHIM_BIND\((\w+), (\w+)\)/gm)].map(
			(match) => `${match[1] ?? ""}!${match[2]}`,
		);
		const listed = NOTIFY_TRAY_PREFLIGHT.map(
			(entry) => `${entry.module.replace(/\.dll$/, "")}!${entry.symbol}`,
		);
		expect(bound.sort()).toEqual(listed.sort());
		for (const symbol of [
			"GetMessageW",
			"DispatchMessageW",
			"PostQuitMessage",
			"AttachThreadInput",
			"CreateThread",
			"CloseHandle",
			"GetCurrentThreadId",
			"InitializeCriticalSection",
			"EnterCriticalSection",
			"LeaveCriticalSection",
		]) {
			expect(listed.some((entry) => entry.endsWith(`!${symbol}`))).toBe(true);
		}
	});

	test("tracks exactly one popup even when a second right-click arrives", () => {
		expect(WORKER_PROC).toContain("if (!g_menu_open) shim_worker_open_menu();");
		const opened = WORKER_OPEN.indexOf("g_menu_open = 1;");
		const tracked = WORKER_OPEN.indexOf("TrackPopupMenu(");
		const closed = WORKER_OPEN.indexOf("g_menu_open = 0;");
		expect(opened).toBeGreaterThan(0);
		expect(tracked).toBeGreaterThan(opened);
		expect(closed).toBeGreaterThan(tracked);
	});

	test("keeps the popup with its own window and its existing flags", () => {
		// Windows refuses SetForegroundWindow from a non-foreground thread, so the worker borrows
		// Bun's input queue for that one call, then detaches before the modal loop starts.
		const attached = WORKER_OPEN.indexOf("AttachThreadInput(g_main_tid, worker_tid, 1)");
		const foreground = WORKER_OPEN.indexOf("SetForegroundWindow(owner);");
		const detached = WORKER_OPEN.indexOf("AttachThreadInput(g_main_tid, worker_tid, 0)");
		expect(attached).toBeGreaterThanOrEqual(0);
		expect(foreground).toBeGreaterThan(attached);
		expect(detached).toBeGreaterThan(foreground);
		expect(WORKER).toContain("g_main_tid = GetCurrentThreadId();");
		expect(WORKER_OPEN).toContain("shim_h owner = g_worker_hwnd;");
		expect(WORKER_OPEN).not.toContain("g_worker_hwnd, 0);");
		expect(WORKER_OPEN).toContain(
			"SHIM_TPM_RETURNCMD | SHIM_TPM_RIGHTBUTTON | SHIM_TPM_NONOTIFY",
		);
		expect(WORKER_OPEN).toContain("DestroyMenu(menu);");
		expect(WORKER_OPEN.indexOf("DestroyMenu(menu);")).toBeGreaterThan(
			WORKER_OPEN.indexOf("TrackPopupMenu("),
		);
	});

	test("runs its own queue, never a second pump on Bun's thread", () => {
		expect(CODE).not.toContain("PeekMessageW");
		expect(CODE).not.toContain("WaitForSingleObject");
		expect(WORKER).toContain("while (GetMessageW(&msg, 0, 0, 0) > 0) DispatchMessageW(&msg);");
	});
});
