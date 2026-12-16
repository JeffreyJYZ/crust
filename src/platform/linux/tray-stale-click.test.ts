/**
 * The Linux stale-click-on-replacement case: a row chosen on a menu that has since been replaced
 * must not fire the row at the same index in the new menu.
 *
 * Two proofs, both runnable on macOS with no GTK or libnotify. The source assertions read the
 * shipped C unit and prove the clear is in `shim_tray_menu` before the detach early return. The
 * seam tests drive the real adapter and plugin with a fake that mirrors that C behaviour: a menu
 * replacement drops a recorded click. Together they cover the fix without compiling the shim.
 */
import { describe, expect, test } from "bun:test";
import { createTrayPlugin } from "@/plugins/tray";
import { recordingContext } from "@/plugins/tray-fake.ts";
import { fakeNotifyTray, type FakeNotifyTrayOptions } from "./notify-tray-fake.ts";
import type { LinuxNotifyTrayShim } from "./notify-tray-ffi.ts";
import { readNotifyTrayPart } from "./notify-tray-source.ts";
import { linuxTrayAdapter } from "./tray-adapter.ts";

const TRAY = readNotifyTrayPart("81_tray.c");
const MENU = TRAY.slice(TRAY.indexOf("int shim_tray_menu("), TRAY.indexOf("// The hover text"));

/** A fake shim whose menu replacement drops the pending click, as the fixed C now does. */
function fixedShim(options: FakeNotifyTrayOptions = {}, calls: string[] = []) {
	const base = fakeNotifyTray(options, calls);
	let pending: number | undefined;
	const shim: LinuxNotifyTrayShim = {
		...base,
		shim_tray_menu(joined, count) {
			// The row belonged to the menu that is being destroyed; the replacement never sees it.
			pending = undefined;
			return base.shim_tray_menu(joined, count);
		},
		shim_tray_click() {
			const next = pending ?? -1;
			pending = undefined;
			return next;
		},
	};
	return {
		shim,
		press: (row: number): void => {
			pending = row;
		},
	};
}

const built = (options: FakeNotifyTrayOptions = {}) => {
	const { shim, press } = fixedShim(options);
	const adapter = linuxTrayAdapter({ shim: () => shim });
	return { adapter, plugin: createTrayPlugin(adapter), press };
};

describe("the C unit drops a click when the menu is replaced", () => {
	test("shim_tray_menu clears g_click after destroy and before the detach return", () => {
		const destroy = MENU.indexOf("gtk_widget_destroy(g_menu);");
		const clear = MENU.indexOf("g_click = -1;");
		const detach = MENU.indexOf("if (!joined || count <= 0) return 1;");
		expect(destroy).toBeGreaterThan(-1);
		expect(clear).toBeGreaterThan(destroy);
		expect(detach).toBeGreaterThan(clear);
	});

	test("destroy and the click read still clear the same slot", () => {
		const destroy = TRAY.slice(
			TRAY.indexOf("int shim_tray_destroy("),
			TRAY.indexOf("// The row clicked"),
		);
		expect(destroy).toContain("g_click = -1;");
		expect(TRAY).toContain("int index = g_click;\n\tg_click = -1;");
	});
});

describe("a stale click through the Linux tray seam", () => {
	test("[A, B] then [X, Y, Z] drops a click recorded against the old menu", () => {
		const { adapter, plugin, press } = built();
		const { ctx, events } = recordingContext();
		const fired: string[] = [];
		plugin.commands.setMenu({ items: [{ label: "A" }, { label: "B" }] }, ctx);
		press(1);
		plugin.commands.setMenu(
			{
				items: [
					{ label: "X" },
					{ label: "Y", onClick: () => fired.push("Y") },
					{ label: "Z" },
				],
			},
			ctx,
		);
		expect(adapter.pollClick()).toBe(-1);
		expect(fired).toEqual([]);
		expect(events).toEqual([]);
	});

	test("an empty menu drops a click recorded against the menu it detaches", () => {
		const { adapter, plugin, press } = built();
		const { ctx, events } = recordingContext();
		let fired = 0;
		plugin.commands.setMenu({ items: [{ label: "A", onClick: () => fired++ }] }, ctx);
		press(0);
		plugin.commands.setMenu({ items: [] }, ctx);
		expect(adapter.pollClick()).toBe(-1);
		expect(fired).toBe(0);
		expect(events).toEqual([]);
	});

	test("a click with no menu replacement still fires its own row", () => {
		const { adapter, plugin, press } = built();
		const { ctx, events } = recordingContext();
		const fired: string[] = [];
		plugin.commands.setMenu(
			{ items: [{ label: "A" }, { label: "B", onClick: () => fired.push("B") }] },
			ctx,
		);
		press(1);
		expect(adapter.pollClick()).toBe(1);
		expect(fired).toEqual(["B"]);
		expect(events).toEqual([["tray:click", { index: 1, label: "B" }]]);
	});
});
