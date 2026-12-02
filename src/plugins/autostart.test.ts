/**
 * `crust:autostart` against a temp home: the plist path, its contents, the atomic write leaving no temp file
 * behind, and a refusal that names the missing app. launchd itself is not under test — nothing here loads a
 * plist, so these proofs stop at "the file launchd would read is correct". The disable/isEnabled half lives
 * in `autostart-state.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { createAutostartPlugin } from "@/plugins/autostart";
import { bundle, call, ID, scratch } from "./autostart-fixture.ts";

describe("autostart.enable", () => {
	test("writes a RunAtLoad LaunchAgent at Library/LaunchAgents/<id>.plist, atomically", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "darwin",
			});
			const app = await bundle(home);
			const result = await call(plugin, "enable", { appPath: app });

			const plist = join(home, "Library", "LaunchAgents", `${ID}.plist`);
			expect(result).toEqual({ ok: true, enabled: true, path: plist });
			const text = await readFile(plist, "utf8");
			expect(text).toContain("<key>Label</key>");
			expect(text).toContain(`<string>${ID}</string>`);
			expect(text).toContain("<key>RunAtLoad</key>");
			expect(text).toContain(`<string>${app}</string>`);
			// launchd execs argv[0]; a .app is a directory, so the bundle goes through /usr/bin/open.
			expect(text).toContain("<string>/usr/bin/open</string>");
			// The temp sibling is renamed away, so launchd only ever sees whole plists.
			expect(await readdir(join(home, "Library", "LaunchAgents"))).toEqual([`${ID}.plist`]);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("reads the bundle id from Info.plist when the adapter has none", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({ home, platform: "darwin" });
			const app = await bundle(home, ID);
			const result = await call(plugin, "enable", { appPath: app });
			expect(result).toEqual({
				ok: true,
				enabled: true,
				path: join(home, "Library", "LaunchAgents", `${ID}.plist`),
			});
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("a missing app is not-found, naming the path", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "darwin",
			});
			const missing = join(home, "Nope.app");
			const result = await call(plugin, "enable", { appPath: missing });
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.code).toBe("not-found");
			expect(result.message).toContain(missing);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("no bundle id anywhere is bad-request, not a guessed name", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({ home, platform: "darwin" });
			const app = await bundle(home);
			const result = await call(plugin, "enable", { appPath: app });
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.code).toBe("bad-request");
			expect(result.message).toContain(app);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});

	test("a directory that is not a bundle is refused instead of being exec'd", async () => {
		const home = await scratch();
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "darwin",
			});
			const dir = join(home, "tools");
			await mkdir(dir, { recursive: true });
			const result = await call(plugin, "enable", { appPath: dir });
			expect(result).toMatchObject({ ok: false, code: "bad-request" });
			expect(await call(plugin, "isEnabled")).toMatchObject({
				ok: true,
				enabled: false,
			});
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});
