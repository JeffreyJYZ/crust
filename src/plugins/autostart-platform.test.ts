/**
 * `crust:autostart` on the platforms that are not macOS, proved on this macOS machine by injecting
 * `platform`. The defect this file exists for: `enable` answered `{ ok: true, enabled: true }` on Windows
 * and Linux while writing a LaunchAgent plist neither OS reads, so an app believed it would start at login
 * and it would not. Windows is refused by name here; Linux gets its own XDG entry in
 * `autostart-linux.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { createAutostartPlugin } from "@/plugins/autostart";
import { call, ID } from "./autostart-fixture.ts";
import { executable, present, scratch } from "./autostart-platform-fixture.ts";

describe("autostart on Windows", () => {
	test("enable refuses by name instead of answering ok, and writes no macOS tree", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "win32",
			});
			const app = await executable(home);
			const result = await call(plugin, "enable", { appPath: app });

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.code).toBe("unsupported-platform");
			// The message names the mechanism Windows would need, so a caller learns why.
			expect(result.message).toContain("CurrentVersion\\Run");
			// The regression: nothing shaped like a LaunchAgent may appear on this platform.
			expect(await present(join(home, "Library"))).toBe(false);
			expect(await present(join(home, ".config"))).toBe(false);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("disable and isEnabled refuse too, without needing a bundle id", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({ home, platform: "win32" });
			for (const command of ["disable", "isEnabled"]) {
				const result = await call(plugin, command);
				expect(result).toMatchObject({
					ok: false,
					code: "unsupported-platform",
				});
			}
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("a platform with no mechanism at all is refused the same way", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "freebsd",
			});
			const result = await call(plugin, "isEnabled");
			expect(result).toMatchObject({
				ok: false,
				code: "unsupported-platform",
			});
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});
