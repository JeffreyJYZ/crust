/**
 * `crust:downloads`'s destination rules: `setDirectory` stays inside the app's data root and retargets the
 * adapter, a traversal is refused, a relative path is refused, and a sibling whose name merely starts the
 * root is outside it. Split from `downloads.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";

import { isNotImplemented, type NotImplemented } from "@/plugins/define.ts";
import { createDownloadsPlugin } from "@/plugins/downloads.ts";
import { DOWNLOADS_ROOT, fakeDownloads, recorder } from "@/plugins/downloads-fake.ts";

const ROOT = DOWNLOADS_ROOT;

function ok<T>(value: T | NotImplemented): T {
	if (isNotImplemented(value)) throw new Error(`not-implemented: ${value.message}`);
	return value;
}

describe("downloads directory", () => {
	test("setDirectory stays inside the data root and retargets the adapter", async () => {
		const { adapter, directories } = fakeDownloads();
		const { ctx } = recorder();
		const plugin = createDownloadsPlugin(adapter, { root: ROOT });

		const inside = join(ROOT, "files");
		expect(ok(await plugin.commands.setDirectory({ path: inside }, ctx))).toEqual({
			ok: true,
			directory: resolve(inside),
		});
		expect(directories).toContain(resolve(inside));
		expect(ok(await plugin.commands.directory({}, ctx))).toEqual({
			ok: true,
			directory: resolve(inside),
		});

		await expect(
			plugin.commands.setDirectory({ path: join(ROOT, "..", "elsewhere") }, ctx),
		).rejects.toMatchObject({ code: "bad-request" });
		await expect(plugin.commands.setDirectory({ path: "relative" }, ctx)).rejects.toMatchObject(
			{
				code: "bad-request",
			},
		);
	});

	test("a sibling whose name merely starts the root is outside it", async () => {
		const { adapter } = fakeDownloads();
		const plugin = createDownloadsPlugin(adapter, { root: ROOT });
		await expect(
			plugin.commands.setDirectory({ path: `${ROOT}-other` }, recorder().ctx),
		).rejects.toMatchObject({ code: "bad-request" });
	});
});
