/**
 * What the notification + tray C unit says about itself, read off its own source.
 *
 * These are read-from-code claims, not measurements: nothing here runs Win32. What they do prove is
 * that the unit cannot quietly acquire the three things this layer must not have, a second message
 * pump on Bun's thread, a `NOTIFYICONDATAW` that crosses `bun:ffi`, or a bound entry point nobody
 * classified. The tray worker's own queue is a separate thread and is checked in
 * `tray-menu-thread.test.ts`, not here.
 */
import { describe, expect, test } from "bun:test";
import { NOTIFY_TRAY_PREFLIGHT } from "./notify-tray-ffi.ts";
import {
	NOTIFY_TRAY_PART_NAMES,
	NOTIFY_TRAY_PART_PATHS,
	NOTIFY_TRAY_PARTS,
	notifyTraySource,
	readNotifyTrayPart,
} from "./notify-tray-source.ts";

const SHARED = readNotifyTrayPart("60_notify_tray.c");
const LOAD = readNotifyTrayPart("60b_notify_load.c");
const NOTIFY = readNotifyTrayPart("61_notify.c");
const TRAY = readNotifyTrayPart("62_tray.c");
const WORKER = readNotifyTrayPart("62b_tray_thread.c");
const ALL = `${SHARED}\n${LOAD}\n${NOTIFY}\n${TRAY}\n${WORKER}`;
/** The same text with its `//` comment lines dropped, for the assertions about what the code calls. */
const CODE = ALL.split("\n")
	.filter((line) => !line.trim().startsWith("//"))
	.join("\n");

describe("the unit's parts", () => {
	test("five parts, in the order the statics need", () => {
		expect(NOTIFY_TRAY_PART_NAMES).toEqual([
			"60_notify_tray.c",
			"60b_notify_load.c",
			"61_notify.c",
			"62_tray.c",
			"62b_tray_thread.c",
		]);
		expect(NOTIFY_TRAY_PART_PATHS).toHaveLength(5);
		expect(NOTIFY_TRAY_PARTS).toHaveLength(5);
	});

	test("the embedded source is the parts, joined and LF-only", () => {
		expect(notifyTraySource).toBe(NOTIFY_TRAY_PARTS.join("\n"));
		expect(notifyTraySource).not.toContain("\r");
		expect(NOTIFY_TRAY_PARTS[0]).toBe(SHARED);
	});

	test("nothing is linked: the only imports are the two that resolve", () => {
		// `cc()` links nothing, so an `#include` or a third `extern` import is a load-time fault.
		expect(CODE).not.toContain("#include");
		const externs = [...CODE.matchAll(/^extern .*?(\w+)\(/gm)].map((match) => match[1]);
		expect(externs).toEqual(["LoadLibraryA", "GetProcAddress"]);
	});
});

describe("the pump", () => {
	/**
	 * The main hidden window is dispatched by the app's own `shim_pump`, because a second
	 * `PeekMessageW` loop on Bun's thread would steal every message from the first. The worker owns
	 * its own window and queue on its own thread, so its `GetMessageW`/`DispatchMessageW` loop is the
	 * only dispatch this unit may contain, and only in the worker part.
	 */
	test("no peek loop, and dispatch only on the worker's own queue", () => {
		expect(CODE).not.toContain("PeekMessageW");
		expect(CODE.match(/DispatchMessageW\(&msg\)/g)?.length).toBe(1);
		expect(WORKER).toContain("GetMessageW(&msg, 0, 0, 0)");
		expect(WORKER).toContain("DispatchMessageW(&msg)");
		expect(TRAY).toContain("DefWindowProcW(hwnd, msg, wp, lp)");
	});
});

describe("NOTIFYICONDATAW", () => {
	test("is built on the C stack, never allocated and never passed to bun:ffi", () => {
		expect(ALL).toContain("shim_nid nid;");
		expect(CODE).not.toContain("malloc");
		// The size the shell validates is the struct's own, so a layout change cannot leave cbSize
		// at a stale constant: the icon, the balloon, the tooltip and the delete each build one.
		expect(ALL.match(/nid\.cbSize = \(unsigned int\)sizeof\(nid\);/g)?.length).toBe(4);
	});

	test("the balloon is NIF_INFO on NIM_MODIFY, and nothing else", () => {
		expect(SHARED).toContain("#define SHIM_NIF_INFO 16u");
		expect(NOTIFY).toContain("nid.uFlags = SHIM_NIF_INFO;");
		expect(NOTIFY).toContain("Shell_NotifyIconW(SHIM_NIM_MODIFY, &nid)");
		expect(NOTIFY).toContain("nid.szInfoTitle");
	});

	test("the menu is modal with TPM_RETURNCMD on the worker, so a click is a number", () => {
		expect(WORKER).toContain("SHIM_TPM_RETURNCMD");
		expect(WORKER).toContain("TrackPopupMenu(");
		// Both halves of the documented dismissal fix stay with the window that owns the menu.
		expect(WORKER).toContain("SetForegroundWindow(owner);");
		expect(WORKER).toContain("PostMessageW(owner, SHIM_WM_NULL, 0, 0);");
	});
});

describe("the WM_COMMAND click path", () => {
	/**
	 * A raw index without its generation is a stale click waiting to happen: the adapter compares the
	 * two against its own menu generation before it dispatches a row.
	 */
	test("every g_click write in the arm also writes g_click_generation", () => {
		const start = CODE.indexOf("if (msg == SHIM_WM_COMMAND)");
		const end = CODE.indexOf("return DefWindowProcW", start);
		const arm = CODE.slice(start, end);
		const writes = [...arm.matchAll(/g_click = [^;]+;/g)];
		expect(writes.length).toBeGreaterThan(0);
		for (const write of writes) {
			const after = arm.slice((write.index ?? 0) + write[0].length);
			expect(after).toMatch(/g_click_generation = [^;]+;/);
		}
	});
});

describe("the entry points the C binds", () => {
	/**
	 * Every `SHIM_BIND(module, Name)` has a preflight entry naming the same module, and every entry
	 * names a symbol the C still binds. A new call cannot arrive unclassified, and a deleted one
	 * cannot leave a stale row claiming a remedy for something nobody calls.
	 */
	test("are exactly the preflight table, module for module", () => {
		const modules: Record<string, string> = {
			user32: "user32.dll",
			kernel32: "kernel32.dll",
			shell32: "shell32.dll",
		};
		// Anchored at the indented call site, so the `#define SHIM_BIND(module, name)` header itself is
		// not read as a binding.
		const bound = [...CODE.matchAll(/^\tSHIM_BIND\((\w+), (\w+)\)/gm)].map(
			(match) => `${modules[match[1] ?? ""] ?? match[1]}!${match[2]}`,
		);
		const listed = NOTIFY_TRAY_PREFLIGHT.map((entry) => `${entry.module}!${entry.symbol}`);
		expect(bound.sort()).toEqual(listed.sort());
	});

	test("each one says what breaks without it", () => {
		for (const entry of NOTIFY_TRAY_PREFLIGHT) {
			expect(entry.breaks.length).toBeGreaterThan(10);
		}
	});
});
