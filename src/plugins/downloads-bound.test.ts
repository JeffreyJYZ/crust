/**
 * The retention and disk-cleanup proofs for `crust:downloads`, kept beside but not inside
 * `downloads.test.ts`: that file is already at the repo's 200-line cap, and the cap is split by
 * responsibility, never by trimming a test. Nothing here downloads a file or builds WebKit.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

describe("download retention", () => {
	test("only the newest MAX_FINISHED_DOWNLOADS settled rows remain", async () => {
		const { adapter, emit } = fakeDownloads();
		const { ctx } = recorder();
		const plugin = createDownloadsPlugin(adapter, { root: DOWNLOADS_ROOT });
		const total = MAX_FINISHED_DOWNLOADS + 3;
		for (let n = 1; n <= total; n++) {
			ok(await plugin.commands.start({ url: `https://crust.dev/${n}.zip` }, ctx));
			emit({
				kind: "finished",
				id: `dl-${n}`,
				text: join(DOWNLOADS_DIRECTORY, `${n}.zip`),
			});
		}
		const ids = ok(await plugin.commands.list({}, ctx)).downloads.map((entry) => entry.id);
		expect(ids).toEqual(
			Array.from(
				{ length: MAX_FINISHED_DOWNLOADS },
				(_, index) => `dl-${total - MAX_FINISHED_DOWNLOADS + index + 1}`,
			),
		);
	});

	test("a download still in flight is never evicted by settled rows", async () => {
		const { adapter, emit } = fakeDownloads();
		const { ctx } = recorder();
		const plugin = createDownloadsPlugin(adapter, { root: DOWNLOADS_ROOT });
		ok(await plugin.commands.start({ url: "https://crust.dev/live.zip" }, ctx));
		const total = MAX_FINISHED_DOWNLOADS + 2;
		for (let n = 2; n <= total; n++) {
			ok(await plugin.commands.start({ url: `https://crust.dev/${n}.zip` }, ctx));
			emit({ kind: "failed", id: `dl-${n}`, text: "lost" });
		}
		const downloads = ok(await plugin.commands.list({}, ctx)).downloads;
		expect(downloads).toHaveLength(MAX_FINISHED_DOWNLOADS + 1);
		expect(downloads[0]).toMatchObject({
			id: "dl-1",
			status: "downloading",
		});
		expect(downloads.at(-1)?.id).toBe(`dl-${total}`);
	});

	test("cancel and failure remove partial files, completion keeps its file", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-downloads-partial-"));
		try {
			const partials = new Map<string, string>();
			const fake = fakeDownloads();
			const adapter = {
				...fake.adapter,
				partialPath: (id: string) => {
					const path = partials.get(id);
					partials.delete(id);
					return path;
				},
			};
			const plugin = createDownloadsPlugin(adapter, {
				root: DOWNLOADS_ROOT,
			});
			const { ctx } = recorder();

			const finishedFile = join(dir, "a.zip");
			writeFileSync(finishedFile, "done");
			ok(await plugin.commands.start({ url: "https://crust.dev/a.zip" }, ctx));
			partials.set("dl-1", finishedFile);
			fake.emit({ kind: "finished", id: "dl-1", text: finishedFile });
			expect(existsSync(finishedFile)).toBe(true);

			const failedFile = join(dir, "b.zip");
			writeFileSync(failedFile, "partial");
			ok(await plugin.commands.start({ url: "https://crust.dev/b.zip" }, ctx));
			partials.set("dl-2", failedFile);
			fake.emit({ kind: "failed", id: "dl-2", text: "lost" });
			expect(existsSync(failedFile)).toBe(false);

			const cancelledFile = join(dir, "c.zip");
			writeFileSync(cancelledFile, "partial");
			ok(await plugin.commands.start({ url: "https://crust.dev/c.zip" }, ctx));
			partials.set("dl-3", cancelledFile);
			ok(await plugin.commands.cancel({ id: "dl-3" }, ctx));
			expect(existsSync(cancelledFile)).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
