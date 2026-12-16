/**
 * A click recorded for one menu must not fire a row of the menu that replaced it.
 *
 * No Win32 runs here: the fake records a generation beside each click and the adapter drops a pair
 * whose menu is gone. Native confirmation of the C half is a Windows CI job.
 */
import { describe, expect, test } from "bun:test";
import { createTrayPlugin } from "@/plugins/tray";
import { recordingContext } from "@/plugins/tray-fake.ts";
import { fakeNotifyTray } from "./notify-tray-fake.ts";
import { windowsTrayAdapter } from "./tray-adapter.ts";

const built = (options: Parameters<typeof fakeNotifyTray>[0] = {}, calls: string[] = []) => {
	const fake = fakeNotifyTray(options, calls);
	const adapter = windowsTrayAdapter({ shim: () => fake });
	return { adapter, fake, plugin: createTrayPlugin(adapter), calls };
};

describe("stale tray clicks on Windows", () => {
	test("a click pending when the menu is replaced by an equal-or-longer one fires nothing", () => {
		const { adapter, plugin } = built({ clicks: [1] });
		const { ctx, events } = recordingContext();
		const fired: string[] = [];
		plugin.commands.setMenu(
			{ items: [{ label: "A" }, { label: "B", onClick: () => fired.push("B") }] },
			ctx,
		);
		// B (index 1) is now queued, before any poll.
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
		expect(adapter.pollClick()).toBe(-1);
	});

	test("a click pending when [A, B] becomes [X, Y] fires nothing", () => {
		const { adapter, plugin } = built({ clicks: [1] });
		const { ctx } = recordingContext();
		let y = 0;
		plugin.commands.setMenu({ items: [{ label: "A" }, { label: "B" }] }, ctx);
		plugin.commands.setMenu(
			{ items: [{ label: "X" }, { label: "Y", onClick: () => y++ }] },
			ctx,
		);
		expect(adapter.pollClick()).toBe(-1);
		expect(y).toBe(0);
	});

	test("a click under the current menu still dispatches in order", () => {
		const { adapter, plugin } = built({ clicks: [1, 0] });
		const { ctx, events } = recordingContext();
		const fired: string[] = [];
		plugin.commands.setMenu(
			{
				items: [
					{ label: "A", onClick: () => fired.push("A") },
					{ label: "B", onClick: () => fired.push("B") },
				],
			},
			ctx,
		);
		expect(adapter.pollClick()).toBe(1);
		expect(adapter.pollClick()).toBe(0);
		expect(fired).toEqual(["B", "A"]);
		expect(events).toEqual([
			["tray:click", { index: 1, label: "B" }],
			["tray:click", { index: 0, label: "A" }],
		]);
	});

	test("a click recorded on the replacement menu still dispatches", () => {
		const { adapter, plugin } = built({ clicks: [1], clickGenerations: [2] });
		const { ctx, events } = recordingContext();
		let y = 0;
		plugin.commands.setMenu({ items: [{ label: "A" }, { label: "B" }] }, ctx);
		plugin.commands.setMenu(
			{ items: [{ label: "X" }, { label: "Y", onClick: () => y++ }] },
			ctx,
		);
		expect(adapter.pollClick()).toBe(1);
		expect(y).toBe(1);
		expect(events).toEqual([["tray:click", { index: 1, label: "Y" }]]);
	});

	test("a refused destroy keeps the generation for the menu that follows", () => {
		const { adapter, plugin } = built({
			clicks: [1],
			clickGenerations: [2],
			destroyResult: 0,
		});
		const { ctx, events } = recordingContext();
		let y = 0;
		plugin.commands.setMenu({ items: [{ label: "A" }, { label: "B" }] }, ctx);
		expect(plugin.commands.destroy().ok).toBe(false);
		plugin.commands.setMenu(
			{ items: [{ label: "X" }, { label: "Y", onClick: () => y++ }] },
			ctx,
		);
		expect(adapter.pollClick()).toBe(1);
		expect(y).toBe(1);
		expect(events).toEqual([["tray:click", { index: 1, label: "Y" }]]);
	});
});
