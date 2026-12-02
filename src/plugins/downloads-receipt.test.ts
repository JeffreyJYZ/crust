/**
 * The receipt half of download retention: a settled row a caller has read is a handle to a file,
 * not cache, so the unread cap must not evict it. Kept apart from `downloads-bound.test.ts`, which
 * is at the repo's 200-line cap, and split by responsibility rather than by trimming the proof.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { isNotImplemented, type NotImplemented } from "@/plugins/define.ts";
import { createDownloadsPlugin, MAX_FINISHED_DOWNLOADS } from "@/plugins/downloads.ts";
import {
	DOWNLOADS_DIRECTORY,
	DOWNLOADS_ROOT,
	fakeDownloads,
	recorder,
} from "@/plugins/downloads-fake.ts";

function ok<T>(value: T | NotImplemented): T {
	if (isNotImplemented(value)) throw new Error(`not-implemented: ${value.message}`);
	return value;
}

describe("download receipts", () => {
	test("a receipt a caller has already read is kept past the unread cap", async () => {
		// The cap counted every settled row, so 69 more downloads evicted a finished row whose `path`
		// the caller still held, and a later `cancel` threw `no download "dl-1"`. A read row is a
		// receipt, not cache: it survives the unread cap.
		const { adapter, emit } = fakeDownloads();
		const { ctx } = recorder();
		const plugin = createDownloadsPlugin(adapter, { root: DOWNLOADS_ROOT });
		ok(await plugin.commands.start({ url: "https://crust.dev/held.zip" }, ctx));
		const held = join(DOWNLOADS_DIRECTORY, "held.zip");
		emit({ kind: "finished", id: "dl-1", text: held });
		expect(ok(await plugin.commands.list({}, ctx)).downloads[0]?.path).toBe(held);
		for (let n = 2; n <= MAX_FINISHED_DOWNLOADS + 6; n++) {
			ok(await plugin.commands.start({ url: `https://crust.dev/${n}.zip` }, ctx));
			emit({
				kind: "finished",
				id: `dl-${n}`,
				text: join(DOWNLOADS_DIRECTORY, `${n}.zip`),
			});
		}
		const rows = ok(await plugin.commands.list({}, ctx)).downloads;
		expect(rows.find((entry) => entry.id === "dl-1")?.path).toBe(held);
	});

	test("a held id stays out of reach of the unread cap for good", async () => {
		const { adapter, emit } = fakeDownloads();
		const { ctx } = recorder();
		const plugin = createDownloadsPlugin(adapter, { root: DOWNLOADS_ROOT });
		ok(await plugin.commands.start({ url: "https://crust.dev/held.zip" }, ctx));
		const held = join(DOWNLOADS_DIRECTORY, "held.zip");
		emit({ kind: "finished", id: "dl-1", text: held });
		expect(ok(await plugin.commands.list({}, ctx)).downloads[0]?.path).toBe(held);
		for (let n = 2; n <= MAX_FINISHED_DOWNLOADS + 6; n++) {
			ok(await plugin.commands.start({ url: `https://crust.dev/${n}.zip` }, ctx));
			emit({
				kind: "finished",
				id: `dl-${n}`,
				text: join(DOWNLOADS_DIRECTORY, `${n}.zip`),
			});
		}
		const rows = ok(await plugin.commands.list({}, ctx)).downloads;
		expect(rows.filter((entry) => entry.id !== "dl-1")).toHaveLength(MAX_FINISHED_DOWNLOADS);
		expect(rows.find((entry) => entry.id === "dl-1")?.path).toBe(held);
	});
});
