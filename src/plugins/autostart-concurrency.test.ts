/**
 * Two enables for one bundle id must both settle. The old temp name was
 * `<target>.<pid>.<Date.now()>.tmp`, so calls in one millisecond shared a file: one rename consumed it
 * and the other failed ENOENT. These tests freeze the clock to make that collision deterministic.
 */

import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createAutostartPlugin } from "@/plugins/autostart";
import { writeAtomic } from "@/plugins/autostart-mechanism";
import { call, ID } from "./autostart-fixture.ts";

const FROZEN_NOW = 1_700_000_000_000;

async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-autostart-concurrent-"));
}

describe("autostart concurrent enables", () => {
	test("two enables for one id both succeed and leave one complete plist", async () => {
		const home = await scratch();
		const originalNow = Date.now;
		Date.now = () => FROZEN_NOW;
		try {
			const plugin = createAutostartPlugin({
				home,
				bundleId: ID,
				platform: "darwin",
			});
			const first = join(home, "First.app");
			const second = join(home, "Second.app");
			await Promise.all([
				mkdir(first, { recursive: true }),
				mkdir(second, { recursive: true }),
			]);

			const [a, b] = await Promise.all([
				call(plugin, "enable", { appPath: first }),
				call(plugin, "enable", { appPath: second }),
			]);
			expect(a).toMatchObject({ ok: true, enabled: true });
			expect(b).toMatchObject({ ok: true, enabled: true });

			const dir = join(home, "Library", "LaunchAgents");
			expect(await readdir(dir)).toEqual([`${ID}.plist`]);
			const text = await readFile(join(dir, `${ID}.plist`), "utf8");
			expect([first, second].filter((path) => text.includes(path))).toHaveLength(1);
			expect(await call(plugin, "isEnabled")).toMatchObject({ ok: true, enabled: true });
		} finally {
			Date.now = originalNow;
			await rm(home, { recursive: true, force: true });
		}
	});

	test("two atomic writes to one target both land with no temp sibling", async () => {
		const home = await scratch();
		const originalNow = Date.now;
		Date.now = () => FROZEN_NOW;
		try {
			const target = join(home, "entry.plist");
			await Promise.all([
				writeAtomic(target, "first\n"),
				writeAtomic(target, "second\n"),
			]);
			const text = await readFile(target, "utf8");
			expect(["first\n", "second\n"]).toContain(text);
			const leftover = (await readdir(home)).filter((name) => name.endsWith(".tmp"));
			expect(leftover).toEqual([]);
		} finally {
			Date.now = originalNow;
			await rm(home, { recursive: true, force: true });
		}
	});

	test("a failed rename leaves no temp file beside an existing directory", async () => {
		const home = await scratch();
		try {
			const target = join(home, "occupied");
			await mkdir(target);
			let failed = false;
			try {
				await writeAtomic(target, "content\n");
			} catch {
				failed = true;
			}
			expect(failed).toBe(true);
			expect((await stat(target)).isDirectory()).toBe(true);
			const leftover = (await readdir(home)).filter((name) => name.endsWith(".tmp"));
			expect(leftover).toEqual([]);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});
