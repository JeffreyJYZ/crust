/**
 * The live status item: create, drive, route clicks, destroy. Limits enforced rather than hidden (full contract in `status-bar.ts`): one live status bar per process, because the runtime class holds a single click IMP and target so every row of every live item would share one handler set, destroying frees the slot and reuses the trampoline, so create/destroy does not allocate per cycle.
 * The click trampoline is never closed: freeing it while an AppKit menu row still points at the target is a SIGABRT with no JavaScript error, so it lives for the process.
 * `createStatusBar()` is a lazy handle: the C unit compiles and `NSStatusItem` is built on the first command, never at plugin build, because most apps never touch a tray.
 */

import { JSCallback } from "bun:ffi";
import { cbuf, checked, ptrValue } from "./status-bar-args";
import { PTR, statusBar, VOID } from "./status-bar-ffi";
import { readbackFrom } from "./status-bar-readback";
import type { StatusBarShim } from "./status-bar-symbols";
import type { StatusBar, StatusBarMenuItem } from "./status-bar-types";

let live: StatusBar | undefined;

/** The status bar this process already has, if any. The handle exists before the item does. */
export function currentStatusBar(): StatusBar | undefined {
	return live;
}

// The click trampoline is one per process: the runtime class registers one IMP,
// so a second JSCallback would never be reached. The dispatch target is swapped
// by each live status bar instead.
let clickCallback: JSCallback | undefined;
let clickRoute: ((index: number) => void) | undefined;

function clickChannel(native: StatusBarShim): JSCallback {
	if (clickCallback !== undefined) return clickCallback;
	clickCallback = new JSCallback(
		(_self: number, _cmd: number, sender: number) => {
			// The sender's `tag` is the row index this module set; reading it is a
			// C call, so no Objective-C object is held on the JavaScript side.
			const index = Number(native.symbols.tray_item_index(Number(sender)) ?? -1);
			if (index < 0) return;
			try {
				clickRoute?.(index);
			} catch {
				// An exception crossing back into AppKit aborts the process.
			}
		},
		{ args: [PTR, PTR, PTR], returns: VOID },
	);
	return clickCallback;
}

function callbackPointer(callback: JSCallback): number {
	const raw: unknown = callback.ptr;
	if (typeof raw === "number") return raw;
	if (typeof raw === "bigint") return Number(raw);
	throw new Error("crust: JSCallback exposed no usable pointer");
}

/**
 * Build the real item and its adapter. Only the lazy handle below calls this,
 * on the first command; it assumes the process slot is already claimed.
 */
function createLive(): StatusBar {
	const native = statusBar();
	const imp = clickChannel(native);
	const item = ptrValue(native.symbols.tray_create(callbackPointer(imp)), "tray_create");
	if (!item) throw new Error("crust: NSStatusBar refused to create a status item");

	const capacity = Number(native.symbols.tray_title_capacity() ?? 0);
	if (capacity <= 0) throw new Error("crust: status_bar.c exposed no title buffer");

	let entries: readonly StatusBarMenuItem[] = [];
	let destroyed = false;

	const requireLive = (what: string): number => {
		if (destroyed || !item) {
			throw new Error(`crust: status bar was destroyed; ${what} needs a live item`);
		}
		return item;
	};

	const bar: StatusBar = {
		setTitle(text: string): void {
			const target = requireLive("setTitle");
			const { p, len } = cbuf(text);
			checked(native.symbols.tray_set_title(target, p, len), "setTitle");
			const applied = String(native.symbols.tray_title_copy(target) ?? "");
			if (len <= capacity - 1 && applied !== text) {
				throw new Error(`crust: status title applied as ${JSON.stringify(applied)}`);
			}
		},

		show(): void {
			checked(native.symbols.tray_set_visible(requireLive("show"), 1), "show");
		},

		/**
		 * The hover tooltip. `-setToolTip:` is on the item on modern AppKit and on its button on
		 * older builds; the C half tries both and answers 0 only when neither responds, so this is
		 * a real application rather than a claim.
		 */
		setTooltip(text: string): void {
			const target = requireLive("setTooltip");
			const { p, len } = cbuf(text);
			checked(native.symbols.tray_set_tooltip(target, p, len), "setTooltip");
		},

		hide(): void {
			checked(native.symbols.tray_set_visible(requireLive("hide"), 0), "hide");
		},

		setMenu(items: readonly StatusBarMenuItem[]): void {
			const target = requireLive("setMenu");
			// Copy first: a caller mutating its array must not change what a click
			// dispatches to.
			const next = items.map((entry) => ({ label: entry.label, onClick: entry.onClick }));

			if (next.length === 0) {
				checked(native.symbols.tray_menu_clear(target), "setMenu (clear)");
				entries = [];
				return;
			}

			checked(native.symbols.tray_menu_begin(target), "setMenu (begin)");
			for (let index = 0; index < next.length; index++) {
				const entry = next[index];
				if (entry === undefined) continue;
				const { p, len } = cbuf(entry.label);
				checked(native.symbols.tray_menu_add(p, len, index), `setMenu (row ${index})`);
			}
			checked(native.symbols.tray_menu_end(target), "setMenu (end)");
			entries = next;
		},

		destroy(): void {
			if (destroyed) return;
			destroyed = true;
			entries = [];
			clickRoute = undefined;
			native.symbols.tray_destroy(item);
		},

		activateRow(index: number): boolean {
			const target = requireLive("activateRow");
			const count = Number(native.symbols.tray_menu_count(target) ?? -1);
			if (!Number.isInteger(index) || index < 0 || index >= count) return false;
			return Number(native.symbols.tray_menu_activate(target, index) ?? 0) === 1;
		},

		readback() {
			return readbackFrom(native, requireLive("readback"));
		},
	};

	clickRoute = (index: number) => {
		const entry = entries[index];
		if (entry === undefined) return;
		entry.onClick?.();
	};

	return bar;
}

/**
 * The tray adapter as a lazy handle. Nothing touches AppKit until the first
 * command: the C unit compiles and `NSStatusItem` is created then, so an app
 * that never uses a tray pays none of the ~53 ms. The handle claims the process
 * slot immediately, so the one-live-bar rule is unchanged, and `destroy()`
 * before any command is a no-op that frees the slot without compiling.
 */
export function createStatusBar(): StatusBar {
	if (live !== undefined) {
		throw new Error(
			"crust: one status bar per process; call destroy() on the live one before creating another",
		);
	}
	let inner: StatusBar | undefined;
	let destroyed = false;
	const requireInner = (what: string): StatusBar => {
		if (destroyed)
			throw new Error(`crust: status bar was destroyed; ${what} needs a live item`);
		return (inner ??= createLive());
	};
	const bar: StatusBar = {
		setTitle: (text) => requireInner("setTitle").setTitle(text),
		setTooltip: (text) => requireInner("setTooltip").setTooltip(text),
		show: () => requireInner("show").show(),
		hide: () => requireInner("hide").hide(),
		setMenu: (items) => requireInner("setMenu").setMenu(items),
		destroy: () => {
			if (destroyed) return;
			destroyed = true;
			inner?.destroy();
			inner = undefined;
			live = undefined;
		},
		readback: () => requireInner("readback").readback(),
		activateRow: (index) => requireInner("activateRow").activateRow(index),
	};
	live = bar;
	return bar;
}
