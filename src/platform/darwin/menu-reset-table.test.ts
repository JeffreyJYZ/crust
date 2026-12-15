/**
 * A refused default-menu install leaves crust's custom bar on screen. Its rows carry tags into
 * `appIds`, so clearing that table first would leave every visible item unable to route a click.
 * No AppKit menu is opened: the native unit and the install call are faked, only the id table and
 * the trampoline's dispatch are asserted.
 */
import { describe, expect, test } from "bun:test";
import type { MenuItemPlan } from "@/plugins/menu";
import {
	APP_TAG_BASE,
	darwinMenuAdapter,
	dispatchMenuTag,
	resolveMenuTag,
	type MenuUnit,
} from "./menu-api.ts";

/** Every C call answers success; the install status is the one this test controls. */
function fakeUnit(): MenuUnit {
	const ok = () => 1;
	return {
		symbols: {
			menu_api_target: ok,
			menu_api_begin: ok,
			menu_api_item: (_l: number, _ln: number, _k: number, _kn: number, _m: number, _t: number) => 1,
			menu_api_submenu: ok,
			menu_api_separator: ok,
			menu_api_close: ok,
			menu_api_install: ok,
			menu_api_popup: ok,
			menu_api_tag: (sender: number) => sender,
			menu_api_read: ok,
			menu_api_read_parent: ok,
			menu_api_read_enabled: ok,
			menu_api_read_has_submenu: ok,
			menu_api_read_mask: ok,
			menu_api_read_title: () => "",
			menu_api_read_key: () => "",
			menu_api_is_default: ok,
			menu_api_mark_default: () => {},
		},
	};
}

const row = (id: string): MenuItemPlan => ({
	label: id,
	id,
	key: "",
	modifiers: [],
	separator: false,
});

describe("menu reset keeps the installed bar routable", () => {
	test("a refused install keeps the id table and its click dispatch, a later success clears it", () => {
		let installStatus = 0;
		const adapter = darwinMenuAdapter({
			unit: fakeUnit(),
			installDefault: () => installStatus,
		});
		adapter.setAppMenu([row("save")]);
		expect(resolveMenuTag(APP_TAG_BASE)).toBe("save");

		const seen: string[] = [];
		const unsubscribe = adapter.onSelect((id) => seen.push(id));
		try {
			expect(() => adapter.reset()).toThrow("restore the default menu");
			expect(resolveMenuTag(APP_TAG_BASE)).toBe("save");
			dispatchMenuTag(APP_TAG_BASE);
			expect(seen).toEqual(["save"]);

			installStatus = 1;
			adapter.reset();
			expect(resolveMenuTag(APP_TAG_BASE)).toBeUndefined();
			dispatchMenuTag(APP_TAG_BASE);
			expect(seen).toEqual(["save"]);
		} finally {
			unsubscribe();
		}
	});
});
