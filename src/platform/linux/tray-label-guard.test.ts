/**
 * Linux tray labels cross a NUL-terminated, fixed-size native buffer. Before these guards a label
 * with an embedded NUL dropped its row and every row after it, and a label past 95 bytes was cut,
 * possibly splitting a multibyte character, while the plugin still reported success.
 */
import { describe, expect, test } from "bun:test";
import { createTrayPlugin } from "@/plugins/tray";
import { readItems, TRAY_LABEL_MAX_BYTES } from "@/plugins/tray-args.ts";
import { cstring } from "./cstring.ts";
import { fakeNotifyTray } from "./notify-tray-fake.ts";
import { readNotifyTrayPart } from "./notify-tray-source.ts";
import { linuxTrayAdapter } from "./tray-adapter.ts";

const MAX = TRAY_LABEL_MAX_BYTES;
const menu = (label: string) => ({ items: [{ label }, { label: "after" }] });

const built = () => {
	const calls: string[] = [];
	const fake = fakeNotifyTray({}, calls);
	const adapter = linuxTrayAdapter({ shim: () => fake });
	return { adapter, fake, plugin: createTrayPlugin(adapter), calls };
};

describe("tray labels at the shared validator", () => {
	test("an embedded NUL is refused before either platform's encoder", () => {
		const answer = readItems(menu("before\0after"));
		expect(typeof answer).toBe("string");
		expect(String(answer)).toContain("NUL");
	});
});

describe("tray labels on Linux", () => {
	test("a NUL label is refused before C sees the joined payload", () => {
		const { plugin, calls, fake } = built();
		expect(plugin.commands.setMenu(menu("before\0after"))).toMatchObject({
			ok: false,
			code: "invalid-menu",
		});
		expect(calls).toEqual([]);
		expect(fake.labels).toBe("");
	});

	test("ASCII at 95 bytes reaches C whole, 96 is refused by name", () => {
		const exact = "a".repeat(MAX);
		const { adapter, plugin, calls } = built();
		expect(plugin.commands.setMenu(menu(exact))).toMatchObject({ ok: true });
		expect(calls).toContain(`menu:2:${exact}\nafter`);
		expect(() => adapter.setMenu([{ label: "a".repeat(MAX + 1) }])).toThrow(/95/);
		expect(calls).toHaveLength(1);
	});

	test("a multibyte character crossing 95 bytes is refused, not split", () => {
		const split = "a".repeat(MAX - 1) + "\u00e9";
		expect(new TextEncoder().encode(split).length).toBe(MAX + 1);
		const { adapter, plugin, calls } = built();
		expect(plugin.commands.setMenu(menu(split))).toMatchObject({
			ok: false,
			code: "invalid-menu",
		});
		expect(() => adapter.setMenu([{ label: split }])).toThrow(/UTF-8/);
		expect(calls).toEqual([]);
	});

	test("the Linux encoder refuses an embedded NUL", () => {
		expect(() => cstring("before\0after")).toThrow(/embedded NUL/);
		expect(() => cstring("plain")).not.toThrow();
	});
});

describe("the Linux native menu buffer", () => {
	test("an overlong label is refused rather than cut at 95 bytes", () => {
		const tray = readNotifyTrayPart("81_tray.c");
		expect(tray).toContain('shim_reason("a tray label exceeded the native buffer"');
		expect(tray).not.toContain("an over-long label keeps its first 95 bytes");
	});
});
