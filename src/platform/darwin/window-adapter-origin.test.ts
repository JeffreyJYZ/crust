/**
 * The macOS relative-base rule as a fake-platform unit test, not a live WebKit run: the plugin
 * appends the document token before the adapter resolves, so a foreign tracked window must never be
 * chosen as the base. Windows and Linux carry the same rule in `document-base.ts`.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { setBridgeToken } from "@/bridge/window-identity.ts";
import { WindowAdapterError } from "@/plugins/window";
import { darwinWindowAdapter } from "./window-adapter.ts";
import type { DarwinPlatform } from "./platform.ts";

const BRIDGE = "http://127.0.0.1:45000/";

function platform(documents: Record<string, string>): DarwinPlatform {
	const open = new Set(Object.keys(documents));
	return {
		window: (label: string) => (open.has(label) ? { label } : undefined),
		windowLabels: () => [...open],
		windowUrl: (label: string) => documents[label],
		createWindow: (options: { label: string; url?: string }) => {
			open.add(options.label);
			documents[options.label] = options.url ?? "";
			return { label: options.label };
		},
		nativeWindow: (label: string) => (open.has(label) ? 1 : undefined),
		windowNumber: (label: string) => (open.has(label) ? 7 : 0),
		activateOnce: () => {},
	} as unknown as DarwinPlatform;
}

afterEach(() => setBridgeToken(undefined));

describe("darwin relative create base", () => {
	test("a foreign tracked window is refused as a base when the bridge is recorded", () => {
		setBridgeToken("seed", new URL(BRIDGE).origin);
		const target = platform({ main: "https://foreign.example/" });
		const adapter = darwinWindowAdapter(target);
		expect(() => adapter.create?.({ label: "child", url: "/next" })).toThrow(
			WindowAdapterError,
		);
		expect(target.windowLabels()).toEqual(["main"]);
	});

	test("a bridge-owned base still resolves a relative child", () => {
		setBridgeToken("seed", new URL(BRIDGE).origin);
		const target = platform({ main: `${BRIDGE}?window=main` });
		const adapter = darwinWindowAdapter(target);
		expect(adapter.create?.({ label: "child", url: "/next" })).toEqual({ label: "child" });
		expect(target.windowUrl("child")).toBe(`${BRIDGE}next`);
	});
});
