/**
 * A label is stored in a 96-byte native buffer with one byte kept for the terminator. Before the
 * byte check, a 96-byte label was reported as applied while the Windows menu kept only its first 95,
 * and a multibyte character split at that boundary could make the row disappear entirely.
 */
import { describe, expect, test } from "bun:test";
import { readItems } from "./tray-args.ts";
import { fakeAdapter } from "./tray-fake.ts";
import { createTrayPlugin } from "./tray.ts";

const MAX = 95;

const menu = (label: string) => ({ items: [{ label }] });

describe("tray label bytes", () => {
	test("95 ASCII bytes fit and 96 are refused with the limit in the reason", () => {
		expect(Array.isArray(readItems(menu("a".repeat(MAX))))).toBe(true);
		const refused = readItems(menu("a".repeat(MAX + 1)));
		expect(typeof refused).toBe("string");
		expect(refused).toContain(String(MAX));
	});

	test("a multibyte character crossing the boundary is refused, not split", () => {
		const fits = "a".repeat(MAX - 2) + "\u00e9";
		const split = "a".repeat(MAX - 1) + "\u00e9";
		expect(Buffer.byteLength(fits, "utf8")).toBe(MAX);
		expect(Buffer.byteLength(split, "utf8")).toBe(MAX + 1);
		expect(Array.isArray(readItems(menu(fits)))).toBe(true);
		expect(typeof readItems(menu(split))).toBe("string");
	});

	test("a refused label is a typed failure and never reaches the adapter", () => {
		const adapter = fakeAdapter();
		const plugin = createTrayPlugin(adapter);
		expect(plugin.commands.setMenu(menu("a".repeat(MAX + 1)))).toMatchObject({
			ok: false,
			code: "invalid-menu",
		});
		expect(adapter.calls).toEqual([]);
	});
});
