/**
 * `crust:menu` selection delivery and adapter misbehaviour. A selection arrives outside any command,
 * so the channel is the context of the most recent one; a throw and a missing member must answer typed
 * failures rather than a rejected invoke. Split from `menu.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { type MenuAdapter, createMenuPlugin } from "@/plugins/menu.ts";
import { fake, recorder } from "./menu-fake.ts";

describe("selection", () => {
	test("a chosen row is pushed as menu with its id, on the last command's context", () => {
		const adapter = fake();
		const plugin = createMenuPlugin(adapter);
		const { ctx, events } = recorder();
		plugin.commands.setAppMenu(
			{ items: [{ label: "Open", id: "file.open" }, { label: "Undo" }] },
			ctx,
		);

		adapter.select("file.open");
		adapter.select("Undo");

		expect(events).toEqual([
			["menu", { id: "file.open" }],
			["menu", { id: "Undo" }],
		]);
	});

	test("a selection before any command carries a context is dropped, never thrown", () => {
		const adapter = fake();
		createMenuPlugin(adapter);
		expect(() => adapter.select("Open")).not.toThrow();
	});
});

describe("a misbehaving adapter", () => {
	test("a throw becomes a typed handler-error", () => {
		const adapter = fake();
		adapter.setAppMenu = () => {
			throw new Error("AppKit refused setMainMenu:");
		};
		expect(
			createMenuPlugin(adapter).commands.setAppMenu({
				items: [{ label: "A" }],
			}),
		).toEqual({
			ok: false,
			code: "handler-error",
			message: "AppKit refused setMainMenu:",
		});
	});

	test("a member the adapter does not implement is named, not called", () => {
		const answer = createMenuPlugin({} as MenuAdapter).commands.setAppMenu({
			items: [{ label: "A" }],
		});
		expect(answer).toEqual({
			ok: false,
			code: "unknown-adapter",
			message: "crust: menu adapter does not implement setAppMenu",
		});
	});
});
