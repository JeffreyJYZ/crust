/**
 * `crust:autostart`'s read side on macOS: `isEnabled` follows the plist that launchd would actually read,
 * and `disable` removes it. The defect these prove against: an older crust wrote the bundle directory as
 * `ProgramArguments[0]`, which launchd cannot exec, yet an `exists` check still answered `enabled: true`.
 */

import { describe, expect, test } from "bun:test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { createAutostartPlugin } from "@/plugins/autostart";
import { bundle, call, ID, scratch } from "./autostart-fixture.ts";

describe("autostart.disable and isEnabled", () => {
	test("isEnabled follows the file, and disable removes it", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "darwin",
			});
			const app = await bundle(home);
			await call(plugin, "enable", { appPath: app });

			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: true,
			});
			expect(await call(plugin, "disable")).toMatchObject({
				ok: true,
				enabled: false,
			});
			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: false,
			});
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("the id enable learned is reused by disable and isEnabled", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({ home, platform: "darwin" });
			const app = await bundle(home, ID);
			await call(plugin, "enable", { appPath: app });
			// No bundleId argument and none on the adapter: the id came from the plist read.
			expect(await call(plugin, "disable")).toMatchObject({
				ok: true,
				enabled: false,
			});
			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: false,
			});
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("isEnabled refuses a plist whose argv would fail execve, even though the file exists", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "darwin",
			});
			const app = await bundle(home);
			await call(plugin, "enable", { appPath: app });
			const plist = join(home, "Library", "LaunchAgents", `${ID}.plist`);
			// An older crust wrote the bundle directory as ProgramArguments[0]. The plist is still
			// there, but launchd would execve a directory; the old `exists` check said enabled: true.
			const wrong = (await readFile(plist, "utf8")).replace(
				"<string>/usr/bin/open</string>\n\t\t<string>" + app + "</string>",
				`<string>${app}</string>`,
			);
			await writeFile(plist, wrong, "utf8");
			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: false,
			});
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("a fresh plugin with no id refuses with bad-request", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({ home, platform: "darwin" });
			const result = await call(plugin, "isEnabled");
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.code).toBe("bad-request");
			expect(result.message).toContain("bundleId");
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});
