/**
 * A launch that asked for its own Space fails by name on a platform that cannot provide one,
 * instead of opening a window on the human's Space. This is the runtime half of the contract:
 * `loadPlatform` is what every launch goes through, and the refusal happens there, before any
 * window exists.
 */

import { afterEach, describe, expect, mock, test } from "bun:test";

import { loadPlatform } from "@/app-loop.ts";
import { CrustError } from "@/bridge/errors";
import type { CrustConfig } from "@/config";
import { LinuxPlatform } from "@/platform/linux";
import type { WindowsPlatformConfig } from "@/platform/windows";
import { WindowsPlatform } from "@/platform/windows/platform.ts";
import { resetSpacePolicy } from "@/plugins/space-policy.ts";

const CONFIG: CrustConfig = {
	app: { id: "land.jyz.space", name: "space", version: "0.0.0" },
	windows: [{ label: "main", width: 800, height: 600 }],
};

const OWN: CrustConfig = { ...CONFIG, testing: { space: "own" } };
const real = process.platform;

function asPlatform(name: NodeJS.Platform): void {
	Object.defineProperty(process, "platform", { value: name, configurable: true });
}

/** Constructing either platform is safe on any host: nothing loads a native library until `start()`. */
mock.module("@/platform/windows", () => ({
	WindowsPlatform,
	createPlatform: (config: WindowsPlatformConfig) => new WindowsPlatform(config),
}));

afterEach(() => {
	asPlatform(real);
	resetSpacePolicy();
});

describe("loadPlatform with testing.space", () => {
	test("linux refuses the launch, naming the key and the platform", async () => {
		asPlatform("linux");
		try {
			await loadPlatform(OWN);
			throw new Error("expected a CrustError");
		} catch (error) {
			expect(error).toBeInstanceOf(CrustError);
			const refusal = error as CrustError;
			expect(refusal.code).toBe("not-implemented");
			expect(refusal.message).toContain("testing.space");
			expect(refusal.message).toContain("linux");
		}
	});

	test("win32 refuses the launch the same way", async () => {
		asPlatform("win32");
		await expect(loadPlatform(OWN)).rejects.toThrow(/testing\.space/);
	});

	test("darwin accepts it, because that is the one platform that can place a window", async () => {
		asPlatform("darwin");
		const platform = await loadPlatform(OWN);
		expect(platform.constructor.name).toBe("DarwinPlatform");
	});

	test("the control: without the key the same two platforms load as they always did", async () => {
		asPlatform("linux");
		expect(await loadPlatform(CONFIG)).toBeInstanceOf(LinuxPlatform);
		asPlatform("win32");
		expect((await loadPlatform(CONFIG)).constructor.name).toBe("WindowsPlatform");
	});
});
