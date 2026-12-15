/**
 * The page-facing close must take the same path as quit and app teardown. A fake platform records
 * `destroy`; the guarded ObjC send is mocked so a direct `-close` is visible as a recorded send
 * instead of a message to a bogus pointer. No AppKit or compiled shim is needed.
 */
import { describe, expect, mock, test } from "bun:test";
import type { DarwinPlatform } from "./platform.ts";

const sends: Array<[number, string]> = [];
const S = new Proxy(
	{},
	{
		get(_target, name: string) {
			if (name === "v0") return (recv: number, sel: string) => sends.push([recv, sel]);
			return () => 0;
		},
	},
);

mock.module("./objc.ts", () => ({
	cstr: (s: string) => s,
	cls: () => 1,
	ptrValue: (v: unknown) => Number(v),
	ptrValueZero: (v: unknown) => Number(v ?? 0),
	SEL: (s: string) => s,
	allocInit: () => 0,
	S,
}));

const { darwinWindowAdapter } = await import("./window-adapter.ts");

function fakePlatform() {
	const destroyed: string[] = [];
	const platform = {
		nativeWindow: (label: string) => (label === "main" ? 101 : undefined),
		webview: (label: string) => (label === "main" ? 201 : undefined),
		destroy: (label: string) => {
			destroyed.push(label);
		},
	} as unknown as DarwinPlatform;
	return { platform, destroyed };
}

describe("darwin page-facing window close", () => {
	test("routes through platform.destroy, not a direct native close", () => {
		sends.length = 0;
		const { platform, destroyed } = fakePlatform();
		const adapter = darwinWindowAdapter(platform);

		adapter.close("main");

		expect(destroyed).toEqual(["main"]);
		expect(sends).toEqual([]);
	});
});
