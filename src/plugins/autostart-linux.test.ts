/**
 * `crust:autostart` on Linux, proved on this macOS machine by injecting `platform`: an XDG desktop entry
 * rather than a plist, its `Exec` quoting, `Hidden=true` read back, `configHome` honoured and an id with a
 * path separator refused. Split from `autostart-platform.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { createAutostartPlugin } from "@/plugins/autostart";
import { call, ID } from "./autostart-fixture.ts";
import { executable, present, scratch } from "./autostart-platform-fixture.ts";

describe("autostart on Linux", () => {
	test("enable writes an XDG entry, not a plist, and answers the path it wrote", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "linux",
			});
			const app = await executable(home);
			const entry = join(home, ".config", "autostart", `${ID}.desktop`);
			const result = await call(plugin, "enable", { appPath: app });

			expect(result).toEqual({ ok: true, enabled: true, path: entry });
			expect(await present(join(home, "Library"))).toBe(false);
			const text = await readFile(entry, "utf8");
			expect(text).toContain("[Desktop Entry]");
			expect(text).toContain("Type=Application");
			expect(text).toContain("X-GNOME-Autostart-enabled=true");
			expect(text).toContain(`Exec=${app}`);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("a path holding a space is quoted, and a $ is escaped twice, so no expansion runs", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "linux",
			});
			const app = await executable(home, "my app$x");
			await call(plugin, "enable", { appPath: app });
			const text = await readFile(
				join(home, ".config", "autostart", `${ID}.desktop`),
				"utf8",
			);
			// `Exec` quoting escapes the `$`, then the key-file string escapes that backslash: `\\$`.
			expect(text).toContain(`Exec="${app.replaceAll("$", "\\\\$")}"`);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("isEnabled reads the entry back, so Hidden=true and a removed file both answer false", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "linux",
			});
			const app = await executable(home);
			const entry = join(home, ".config", "autostart", `${ID}.desktop`);
			await call(plugin, "enable", { appPath: app });
			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: true,
			});

			// The file still exists; the spec's `Hidden` key is what stops it starting.
			const text = await readFile(entry, "utf8");
			await writeFile(entry, `${text}Hidden=true\n`, "utf8");
			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: false,
			});

			expect(await call(plugin, "disable")).toMatchObject({
				ok: true,
				enabled: false,
			});
			expect(await present(entry)).toBe(false);
			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: false,
			});
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("configHome is where XDG_CONFIG_HOME would point", async () => {
		const home = await scratch();
		try {
			const configHome = join(home, "xdg");
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "linux",
				configHome,
			});
			const app = await executable(home);
			const result = await call(plugin, "enable", { appPath: app });
			expect(result).toMatchObject({
				path: join(configHome, "autostart", `${ID}.desktop`),
			});
			expect(await present(join(home, ".config"))).toBe(false);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("an id with a path separator is refused, because it names a file", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({ home, platform: "linux" });
			const app = await executable(home);
			const result = await call(plugin, "enable", {
				appPath: app,
				bundleId: "../../escape",
			});
			expect(result).toMatchObject({ ok: false, code: "bad-request" });
			expect(await present(join(home, "escape.desktop"))).toBe(false);
			expect(await present(join(home, ".config"))).toBe(false);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});
