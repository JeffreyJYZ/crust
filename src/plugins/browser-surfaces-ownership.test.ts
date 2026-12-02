/**
 * Surface identity is the native window instance, not the reusable label, and a window close tears a
 * surface down without waiting for the next browser command. Fake ports prove the store's half; the
 * three adapters supply the real instance from `owner()` / `nativeWindow()`.
 */
import { describe, expect, test } from "bun:test";
import { SurfaceStore } from "./browser-surfaces.ts";

function ports(instance: { value: number }) {
	const released: string[] = [];
	return {
		released,
		windowOpen: () => true,
		instanceOpen: (owner: number) => owner === instance.value,
		release: () => void released.push("released"),
	};
}

describe("browser surface ownership", () => {
	test("a recreated label does not inherit the old surface", () => {
		const instance = { value: 1 };
		const p = ports(instance);
		const store = new SurfaceStore<number>();
		store.set({ label: "docs", web: 7, owner: "main", ownerInstance: 1 });
		instance.value = 2;
		expect(store.mine("docs", p)).toMatchObject({
			ok: false,
			code: "not-found",
		});
		expect(p.released).toEqual(["released"]);
		expect(store.has("docs")).toBe(false);
	});

	test("the window-close path releases without a later browser command", () => {
		const instance = { value: 1 };
		const p = ports(instance);
		const store = new SurfaceStore<number>();
		store.set({ label: "docs", web: 7, owner: "main", ownerInstance: 1 });
		store.releaseOwner(1, p);
		expect(p.released).toEqual(["released"]);
		expect(store.has("docs")).toBe(false);
	});

	test("an explicit close still works", () => {
		const instance = { value: 1 };
		const p = ports(instance);
		const store = new SurfaceStore<number>();
		store.set({ label: "docs", web: 7, owner: "main", ownerInstance: 1 });
		expect(store.close("docs", p)).toEqual({ ok: true, closed: true });
		expect(store.has("docs")).toBe(false);
	});
});
