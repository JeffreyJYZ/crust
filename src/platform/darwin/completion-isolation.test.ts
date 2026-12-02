/**
 * The JS half of the wrap: five superseded operations with ids that used to share a native slot.
 * A completion carrying the first id must never settle the fifth request, and the fifth must still
 * be settled by its own id. Fakes keep the ids and the picture in JS, so no WebKit or window runs.
 */
import { describe, expect, test } from "bun:test";
import { FIND_STATUS, type FindNative } from "./find-unit.ts";
import { darwinFindAdapter, deliverFind } from "./find.ts";
import { SNAPSHOT_STATUS, type SnapshotShim, takeSnapshot } from "./snapshot.ts";
import { twoWindows } from "./webview-target-fixture.ts";
import { webviewResolver } from "./webview-target.ts";

const PICTURE = {
	width: 2200,
	height: 1520,
	scale: 2,
	flat: false,
	png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
};

async function isSettled(promise: Promise<unknown>): Promise<boolean> {
	let settled = false;
	void promise.then(
		() => (settled = true),
		() => (settled = true),
	);
	await Promise.resolve();
	await Promise.resolve();
	return settled;
}

describe("five superseded completions", () => {
	test("a stale snapshot id cannot settle the live capture", async () => {
		const ids: number[] = [];
		let channel: ((id: number, ok: boolean) => void) | undefined;
		const seam: SnapshotShim = {
			available: () => true,
			take(_view, id) {
				ids.push(id);
				return SNAPSHOT_STATUS.started;
			},
			read: () => PICTURE,
			setChannel: (onAnswer) => {
				channel = onAnswer;
			},
		};
		const promises = Array.from({ length: 5 }, () => takeSnapshot(1, seam, 2000));
		for (const promise of promises) void promise.catch(() => {});
		for (const promise of promises.slice(0, 4))
			await expect(promise).rejects.toThrow("superseded");
		expect(ids.length).toBe(5);
		channel?.(ids[0] as number, true);
		expect(await isSettled(promises[4] as Promise<unknown>)).toBe(false);
		channel?.(ids[4] as number, true);
		const live = promises.at(4);
		if (!live) throw new Error("no fifth capture was started");
		expect((await live).width).toBe(2200);
	});

	test("a stale find id cannot settle the live search", async () => {
		const ids: number[] = [];
		const native: FindNative = {
			crust_find_set_sink: () => {},
			crust_find_available: () => 1,
			crust_find_search: (_web, _bytes, _length, _backwards, _case, id) => {
				ids.push(id);
				return FIND_STATUS.started;
			},
			crust_find_repeat: () => FIND_STATUS.started,
			crust_find_block_ready: () => 1,
			crust_find_blocks_drain: () => 1,
			crust_find_blocks_pending: () => 0,
		};
		const adapter = darwinFindAdapter(webviewResolver(twoWindows()), native);
		const promises = Array.from({ length: 5 }, () =>
			adapter.search({ text: "alpha", forward: true, matchCase: false }, "main"),
		);
		for (const promise of promises) void promise.catch(() => {});
		for (const promise of promises.slice(0, 4))
			await expect(promise).rejects.toThrow("superseded");
		deliverFind(ids[0] as number, 1);
		expect(await isSettled(promises[4] as Promise<unknown>)).toBe(false);
		deliverFind(ids[4] as number, 0);
		expect(await promises[4]).toEqual({ matches: 0, found: false });
	});
});
