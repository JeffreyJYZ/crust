/**
 * The `bun:ffi` edge for the notification + tray unit: one `cc()` call, its own symbol table, and the
 * table of Win32 entry points the C resolves.
 *
 * Kept apart from `ffi.ts` on purpose, see `notify-tray-source.ts`, and declared by hand for the
 * same reason every other shim is: every `cstring` argument is a NUL-terminated byte buffer, never a
 * JavaScript string, and `bun:ffi` throws on one before C runs.
 */
import { cc, FFIType } from "bun:ffi";
import { materialiseNativeSource } from "@/native-source.ts";
import { notifyTraySource } from "./notify-tray-source.ts";

const I32 = FFIType.i32;
const CS = FFIType.cstring;

/**
 * The unit's exports, as JavaScript sees them. Every one takes ints or NUL-terminated bytes and
 * returns an int or a static string: no struct, no HWND and no HICON crosses this boundary, the
 * `NOTIFYICONDATAW` the shell reads is built on the C stack.
 */
export interface WindowsNotifyTrayShim {
	/** 1 when every Win32 entry point resolved; 0 with the gap named by `shim_notify_missing`. */
	shim_notify_load(): number;
	shim_notify_ready(): number;
	/** The first entry point that did not resolve, or "", the machine's own report. */
	shim_notify_missing(): string | null;
	/** Why the last tray or balloon call ended as it did, always one line. */
	shim_notify_reason(): string | null;
	/** `GetLastError()` from the last refused call, or 0. */
	shim_notify_last_error(): number;

	/**
	 * One balloon: 0 the shell queued it, 2 an entry point did not resolve, 3 the shell refused,
	 * 4 there is no notification area to attach an icon to.
	 */
	shim_notify_post(title: Uint8Array, body: Uint8Array): number;

	/** Store the menu labels, one per line; 1 stored, 0 an entry point did not resolve. */
	shim_tray_menu(joined: Uint8Array, count: number): number;
	shim_tray_tooltip(text: Uint8Array): number;
	shim_tray_show(): number;
	shim_tray_hide(): number;
	shim_tray_destroy(): number;
	/** The menu generation the pending click was recorded against; -1 once the pair is read. */
	shim_tray_click_generation(): number;
	/** The row clicked since the last call, or -1. Cleared with its generation as it is read. */
	shim_tray_click(): number;
}

/** One Win32 entry point the C resolves at runtime, and what stops working without it. */
export interface NotifyTrayPreflightEntry {
	module: string;
	symbol: string;
	breaks: string;
}

const user32 = (symbol: string, breaks: string): NotifyTrayPreflightEntry => ({
	module: "user32.dll",
	symbol,
	breaks,
});

const kernel32 = (symbol: string, breaks: string): NotifyTrayPreflightEntry => ({
	module: "kernel32.dll",
	symbol,
	breaks,
});

/**
 * Every entry point `60_notify_tray.c` binds with `SHIM_BIND`. `notify-tray-source.test.ts` reads
 * that macro out of the C and fails when a bound symbol is missing here, so this table cannot drift
 * into decoration: it is the list a doctor would print, and the assertion keeps it complete.
 *
 * None of these is in the shared `PREFLIGHT`: this unit resolves its own pointers on its first call
 * and names the one that was absent, which is the whole of what the shared table would have said.
 */
export const NOTIFY_TRAY_PREFLIGHT: readonly NotifyTrayPreflightEntry[] = [
	user32("MultiByteToWideChar", "no title, body, tooltip or label reaches Win32 as text"),
	user32("GetLastError", "a refused call reports no number"),
	user32("GetModuleHandleW", "the hidden window class has no instance to register against"),
	user32("RegisterClassExW", "no hidden window class, so no tray callback and no balloon"),
	user32("CreateWindowExW", "no hidden window, so the notification area has nowhere to call"),
	user32("DefWindowProcW", "unhandled messages fault the hidden window's procedure"),
	user32("DestroyWindow", "tray.destroy leaves the hidden window alive"),
	user32("LoadIconW", "the tray has no icon, and a balloon needs one"),
	user32("CreatePopupMenu", "tray.setMenu has no menu to build"),
	user32("AppendMenuW", "a stored label never becomes a row"),
	user32("DestroyMenu", "every popup leaks its menu handle"),
	user32("TrackPopupMenu", "the menu is built and never shown"),
	user32("GetCursorPos", "the menu has no place to open"),
	user32("SetForegroundWindow", "the menu does not dismiss when the human clicks elsewhere"),
	user32("PostMessageW", "the same dismissal bug, by the documented workaround's other half"),
	user32(
		"RegisterWindowMessageW",
		"Explorer restarts go unnoticed, so the tray icon stays gone after the shell rebuilds",
	),
	user32(
		"GetMessageW",
		"the worker cannot wait for an open-menu message, so no popup ever shows",
	),
	user32("DispatchMessageW", "the worker's open-menu message is never delivered to its window"),
	user32("PostQuitMessage", "tray.destroy cannot stop the worker thread on teardown"),
	user32(
		"AttachThreadInput",
		"the worker cannot borrow Bun's foreground right, so the menu may not dismiss on outside clicks",
	),
	kernel32(
		"InitializeCriticalSection",
		"labels and clicks have no lock, so setMenu can tear a popup or a stale pair can index a new menu",
	),
	kernel32(
		"EnterCriticalSection",
		"the shared labels and click pair are read and written unlocked",
	),
	kernel32(
		"LeaveCriticalSection",
		"a locked section is never released, so the worker or pump stalls",
	),
	kernel32(
		"CreateThread",
		"there is no tray UI thread, so a right-click freezes Bun's pump again",
	),
	kernel32("CloseHandle", "each new worker thread leaks its handle for the life of the process"),
	kernel32(
		"GetCurrentThreadId",
		"the worker cannot borrow Bun's input queue, so SetForegroundWindow may be refused",
	),
	{
		module: "shell32.dll",
		symbol: "Shell_NotifyIconW",
		breaks: "no tray icon and no balloon, this is the whole mechanism on Windows",
	},
];

/** Verified path for the bundled unit; the same call compileNotifyTray() makes. */
export function notifyTraySourcePath(dir?: string): string {
	return materialiseNativeSource("crust-notify-tray", notifyTraySource, dir);
}

/**
 * Materialise the unit in the private verified cache and compile it. `cc()` links nothing: every
 * Win32 entry point is resolved by the C.
 */
export function compileNotifyTray(): WindowsNotifyTrayShim {
	const library = cc({
		source: notifyTraySourcePath(),
		symbols: {
			shim_notify_load: { args: [], returns: I32 },
			shim_notify_ready: { args: [], returns: I32 },
			shim_notify_missing: { args: [], returns: CS },
			shim_notify_reason: { args: [], returns: CS },
			shim_notify_last_error: { args: [], returns: I32 },
			shim_notify_post: { args: [CS, CS], returns: I32 },
			shim_tray_menu: { args: [CS, I32], returns: I32 },
			shim_tray_tooltip: { args: [CS], returns: I32 },
			shim_tray_show: { args: [], returns: I32 },
			shim_tray_hide: { args: [], returns: I32 },
			shim_tray_destroy: { args: [], returns: I32 },
			shim_tray_click_generation: { args: [], returns: I32 },
			shim_tray_click: { args: [], returns: I32 },
		},
	}) as unknown as { symbols: WindowsNotifyTrayShim };
	return library.symbols;
}

let once: WindowsNotifyTrayShim | undefined;

/** Compile at most once per process; `cc()` takes 3–20 ms and the unit lives as long as the app. */
export function notifyTrayShim(): WindowsNotifyTrayShim {
	return (once ??= compileNotifyTray());
}
