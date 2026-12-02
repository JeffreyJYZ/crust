/**
 * `crust:menu` proofs that open no menu: every case drives a fake adapter, so nothing here builds an NSMenu, pops one, or takes focus. Refusals live in `menu-refusals.test.ts`; a context menu blocks in AppKit's tracking loop, so no test may open one. Selection delivery lives in `menu-selection.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { isNotImplemented } from "@/plugins/define.ts";
import { createMenuPlugin, menuPlugin } from "@/plugins/menu.ts";
import { fake } from "./menu-fake.ts";

describe("menu plugin shape", () => {
	test("is named menu, declares all five commands and is frozen", () => {
		const plugin = createMenuPlugin(fake());
		expect(plugin.name).toBe("menu");
		const names = Object.keys(plugin.commands).sort();
		expect(names).toEqual(["isDefault", "read", "reset", "setAppMenu", "showContext"]);
		expect(Object.isFrozen(plugin)).toBe(true);
	});

	test("the default registration answers not-implemented and names NSMenu", async () => {
		expect(menuPlugin.name).toBe("menu");
		const commands = ["setAppMenu", "showContext", "reset", "read", "isDefault"] as const;
		for (const command of commands) {
			const answer = await menuPlugin.commands[command]({
				items: [],
				x: 0,
				y: 0,
			});
			expect(isNotImplemented(answer)).toBe(true);
			if (isNotImplemented(answer)) expect(answer.requires).toBe("NSMenu");
		}
	});
});

describe("setAppMenu", () => {
	test("a nested spec reaches the adapter with ids and accelerators split", () => {
		const adapter = fake();
		const answer = createMenuPlugin(adapter).commands.setAppMenu({
			items: [
				{
					label: "File",
					submenu: [{ label: "Open", accelerator: "Cmd+O" }, { separator: true }],
				},
				{ label: "Quit", accelerator: "Shift+Cmd+Q" },
			],
		});

		expect(answer).toEqual({ ok: true, count: 2 });
		const built = adapter.apps[0] ?? [];
		expect(built.map((item) => item.label)).toEqual(["File", "Quit"]);
		// An id defaults to the label, so a page can listen without inventing one.
		expect(built[1]?.id).toBe("Quit");
		expect(built[0]?.submenu?.[0]).toEqual({
			label: "Open",
			id: "Open",
			key: "o",
			modifiers: ["command"],
			separator: false,
		});
		expect(built[0]?.submenu?.[1]?.separator).toBe(true);
		// Modifier order is canonical, so one accelerator has exactly one spelling.
		expect(built[1]?.modifiers).toEqual(["command", "shift"]);
	});

	test("an empty item list is a legal app menu with no rows", () => {
		const adapter = fake();
		expect(createMenuPlugin(adapter).commands.setAppMenu({ items: [] })).toEqual({
			ok: true,
			count: 0,
		});
		expect(adapter.apps).toEqual([[]]);
	});
});

describe("showContext and reset", () => {
	test("the page point reaches the adapter unchanged", () => {
		const adapter = fake();
		const answer = createMenuPlugin(adapter).commands.showContext({
			items: [{ label: "Copy" }],
			x: 12.5,
			y: 40,
		});
		expect(answer).toEqual({ ok: true, count: 1 });
		expect(adapter.contexts).toEqual([
			{
				items: [
					{
						label: "Copy",
						id: "Copy",
						key: "",
						modifiers: [],
						separator: false,
					},
				],
				x: 12.5,
				y: 40,
			},
		]);
	});

	test("reset reaches the adapter and answers a reset", () => {
		const adapter = fake();
		expect(createMenuPlugin(adapter).commands.reset()).toEqual({
			ok: true,
			reset: true,
		});
		expect(adapter.resets).toBe(1);
	});
});
