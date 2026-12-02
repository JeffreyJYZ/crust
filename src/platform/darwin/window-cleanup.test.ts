/** The failure path of macOS window creation, with the two native sends faked. */
import { describe, expect, test } from "bun:test";

import { abandonCreatedWindow, withWindowCleanup, type WindowCleanup } from "./window-cleanup.ts";

function recorder(): WindowCleanup & { calls: string[] } {
	const calls: string[] = [];
	return {
		calls,
		close: (win) => calls.push(`close:${win.toString(16)}`),
		release: (win) => calls.push(`release:${win.toString(16)}`),
	};
}

describe("partial macOS window cleanup", () => {
	test("abandon closes then releases the retained NSWindow", () => {
		const fake = recorder();
		abandonCreatedWindow(0x10, fake);
		expect(fake.calls).toEqual(["close:10", "release:10"]);
	});

	test("a failed close still releases", () => {
		const fake = recorder();
		fake.close = () => {
			throw new Error("close threw");
		};
		expect(() => abandonCreatedWindow(0x10, fake)).not.toThrow();
		expect(fake.calls).toEqual(["release:10"]);
	});

	test("a throw inside the boundary cleans up and rethrows the original error", () => {
		const fake = recorder();
		expect(() =>
			withWindowCleanup(
				0x10,
				() => {
					throw new Error("load threw");
				},
				fake,
			),
		).toThrow("load threw");
		expect(fake.calls).toEqual(["close:10", "release:10"]);
	});

	test("a successful build leaves the window alone for the registry", () => {
		const fake = recorder();
		expect(withWindowCleanup(0x10, () => 42, fake)).toBe(42);
		expect(fake.calls).toEqual([]);
	});
});
