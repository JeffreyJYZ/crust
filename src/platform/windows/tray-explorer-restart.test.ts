/**
 * Explorer restarts and a failed DestroyWindow, read off the shipped C parts and driven through the
 * fake symbol table. No Win32 runs here: the native behaviour is a Windows CI check. What these
 * tests prove is that the recovery is wired to the thread that owns the icon, that the cached
 * tooltip survives a re-add, that a failed destroy keeps its handle, and that the JS half still
 * reports what C answered instead of hiding it.
 */
import { describe, expect, test } from "bun:test";
import { createTrayPlugin } from "@/plugins/tray";
import { NOTIFY_TRAY_PREFLIGHT } from "./notify-tray-ffi.ts";
import { fakeNotifyTray } from "./notify-tray-fake.ts";
import { readNotifyTrayPart } from "./notify-tray-source.ts";
import { windowsNotificationAdapter } from "./notification-adapter.ts";
import { windowsTrayAdapter } from "./tray-adapter.ts";
import { body, CODE, LOAD, NOTIFY, TRAY, WORKER } from "./tray-source-probe.ts";

const SHARED = readNotifyTrayPart("60_notify_tray.c");
const PROC = body(TRAY, "shim_i64 shim_tray_proc(");
const ENSURE = body(NOTIFY, "static int shim_icon_ensure(void) {");
const TOOLTIP = body(TRAY, "int shim_tray_tooltip(const char *text) {");
const DESTROY = body(TRAY, "int shim_tray_destroy(void) {");
const WORKER_PROC = body(WORKER, "shim_i64 shim_worker_proc(");

describe("TaskbarCreated registration", () => {
	test("the user32 entry point is declared, bound and classified", () => {
		expect(SHARED).toContain(
			"static unsigned int (*RegisterWindowMessageW)(const shim_wchar *name);",
		);
		expect(CODE).toContain("SHIM_BIND(user32, RegisterWindowMessageW)");
		expect(NOTIFY_TRAY_PREFLIGHT).toContainEqual({
			module: "user32.dll",
			symbol: "RegisterWindowMessageW",
			breaks: "Explorer restarts go unnoticed, so the tray icon stays gone after the shell rebuilds",
		});
	});

	test("the bound set still equals the preflight table exactly", () => {
		const modules: Record<string, string> = {
			user32: "user32.dll",
			kernel32: "kernel32.dll",
			shell32: "shell32.dll",
		};
		const bound = [...CODE.matchAll(/^\tSHIM_BIND\((\w+), (\w+)\)/gm)].map(
			(match) => `${modules[match[1] ?? ""] ?? match[1]}!${match[2]}`,
		);
		const listed = NOTIFY_TRAY_PREFLIGHT.map((entry) => `${entry.module}!${entry.symbol}`);
		expect(bound.sort()).toEqual(listed.sort());
	});

	test("load caches the message id before it declares the unit ready, without gating on it", () => {
		expect(SHARED.replace(/\s+/g, "")).toContain(
			"SHIM_TASKBAR_CREATED[]={'T','a','s','k','b','a','r','C','r','e','a','t','e','d',0};",
		);
		const register = LOAD.indexOf(
			"g_taskbar_created = RegisterWindowMessageW(SHIM_TASKBAR_CREATED);",
		);
		const ready = LOAD.indexOf("g_state = 1;");
		expect(register).toBeGreaterThanOrEqual(0);
		expect(ready).toBeGreaterThan(register);
		expect(LOAD).not.toContain("if (!g_taskbar_created) return 0;");
		expect(SHARED).toContain("static unsigned int g_taskbar_created;");
	});
});

describe("recovery after Explorer rebuilds the notification area", () => {
	test("the hidden window clears the flag and re-adds before the DefWindowProcW fallback", () => {
		const arm = PROC.indexOf("if (g_taskbar_created && msg == g_taskbar_created) {");
		const clear = PROC.indexOf("g_added = 0;", arm);
		const ensure = PROC.indexOf("shim_icon_ensure();", arm);
		const fallback = PROC.indexOf("return DefWindowProcW(hwnd, msg, wp, lp);");
		expect(arm).toBeGreaterThanOrEqual(0);
		expect(PROC.slice(arm, clear)).toContain("g_added && g_hwnd");
		expect(clear).toBeGreaterThan(arm);
		expect(ensure).toBeGreaterThan(clear);
		expect(fallback).toBeGreaterThan(ensure);
	});

	test("only a shown icon is re-added, so a hidden icon stays hidden across a restart", () => {
		const arm = PROC.indexOf("if (g_taskbar_created && msg == g_taskbar_created) {");
		const end = PROC.indexOf("\n\t}", arm);
		expect(PROC.slice(arm, end)).toContain("if (g_added && g_hwnd) {");
		expect(PROC.slice(arm, end)).not.toContain("shim_tray_hide");
	});

	test("the worker window never handles the shell message or owns the icon", () => {
		expect(WORKER_PROC).not.toContain("g_taskbar_created");
		expect(WORKER_PROC).not.toContain("shim_icon_ensure");
	});

	test("the re-add uses the cached tooltip, which the setter writes before NIM_MODIFY", () => {
		expect(SHARED).toContain('static char g_tip[128] = "crust";');
		expect(ENSURE).toContain("shim_utf16(g_tip, nid.szTip, 128);");
		expect(ENSURE).not.toContain('shim_utf16("crust", nid.szTip, 128);');
		const cache = TOOLTIP.indexOf("shim_copy(g_tip, 128, text);");
		const modify = TOOLTIP.indexOf("Shell_NotifyIconW(SHIM_NIM_MODIFY, &nid)");
		expect(cache).toBeGreaterThanOrEqual(0);
		expect(modify).toBeGreaterThan(cache);
	});
});

describe("DestroyWindow failure", () => {
	test("the handle and icon flag are cleared only after a successful destroy", () => {
		const branch = DESTROY.indexOf("if (DestroyWindow(g_hwnd)) {");
		const handle = DESTROY.indexOf("g_hwnd = 0;", branch);
		const added = DESTROY.indexOf("g_added = 0;", branch);
		const reason = DESTROY.indexOf('shim_reason_set("DestroyWindow(g_hwnd) returned FALSE")');
		const ok = DESTROY.indexOf("ok = 0;");
		expect(branch).toBeGreaterThanOrEqual(0);
		expect(handle).toBeGreaterThan(branch);
		expect(added).toBeGreaterThan(branch);
		expect(DESTROY.indexOf("g_hwnd = 0;")).toBe(handle);
		expect(reason).toBeGreaterThan(branch);
		expect(ok).toBeGreaterThan(reason);
		expect(DESTROY).toContain("if (ok) g_menu_generation = 0;");
	});

	test("a refused destroy reaches the page as a typed handler-error with C's reason", () => {
		const plugin = createTrayPlugin(
			windowsTrayAdapter({
				shim: () =>
					fakeNotifyTray({
						destroyResult: 0,
						reason: "DestroyWindow(g_hwnd) returned FALSE",
					}),
			}),
		);
		expect(plugin.commands.destroy()).toEqual({
			ok: false,
			code: "handler-error",
			message: "crust: tray.destroy was not applied, DestroyWindow(g_hwnd) returned FALSE",
		});
	});
});

describe("the JS half stays honest across a restart", () => {
	test("show reaches C on every call, with no already-shown suppression", () => {
		const fake = fakeNotifyTray();
		const plugin = createTrayPlugin(windowsTrayAdapter({ shim: () => fake }));
		expect(plugin.commands.show()).toEqual({ ok: true, active: true });
		expect(plugin.commands.show()).toEqual({ ok: true, active: true });
		expect(fake.calls.filter((call) => call === "show")).toHaveLength(2);
	});

	test("a refused post still reports the status and reason the C half recorded", () => {
		const reason = "Shell_NotifyIconW(NIM_MODIFY, NIF_INFO) returned FALSE";
		const adapter = windowsNotificationAdapter({
			shim: () => fakeNotifyTray({ postStatus: 3, reason }),
		});
		expect(adapter.post({ title: "t", body: "b" })).toEqual({ status: 3, reason });
	});
});
