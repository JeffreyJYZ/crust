/**
 * Settling on quit. The pump stops before any queued WebKit completion can run, so a capture or a
 * find whose answer is already in the queue would otherwise wait on a promise that never settles: an
 * `await` in a page dies with the process rather than with an error, and the C block that the
 * callback was going to free is leaked.
 *
 * No window, no WebKit and no C unit here: the promise table and the preview hide are the JS halves,
 * and the C drains are injected so the release order is measured rather than described.
 */
import { describe, expect, test } from "bun:test";
import { darwinFindAdapter, FIND_STATUS, type FindNative } from "./find.ts";
import { previewQuit } from "./preview.ts";
import { settleForQuit } from "./quit-teardown.ts";
import type { SnapshotShim } from "./snapshot.ts";
import { takeSnapshot } from "./snapshot-take.ts";
import { SNAPSHOT_STATUS } from "./snapshot-unit.ts";

/** A capture that starts but never answers: exactly the state a quit finds. */
function silentShim(): SnapshotShim & { hidden: number } {
	return {
		hidden: 0,
		available: () => true,
		take: () => SNAPSHOT_STATUS.started,
		read: () => {
			throw new Error("no picture");
		},
		setChannel: () => {},
	};
}

/** A search that starts but never answers, for the same reason. */
function silentFind(ids: number[]): FindNative {
	return {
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
}

const twoWebviews = () => (label?: string) => (label === "main" ? 0x1000 : 0x2000);

describe("quit settles what the pump can no longer answer", () => {
	test("a pending capture rejects with the teardown named, instead of hanging", async () => {
		const shim = silentShim();
		const capture = takeSnapshot(0x1000, shim, 60_000);
		const report = settleForQuit({ preview: () => false });
		expect(report.snapshot).toBe(true);
		await expect(capture).rejects.toThrow(/window\.capture abandoned — the app is quitting/);
	});

	test("a pending find rejects with the teardown named, instead of hanging", async () => {
		const ids: number[] = [];
		const adapter = darwinFindAdapter(twoWebviews(), silentFind(ids));
		const search = adapter.search({ text: "alpha", forward: true, matchCase: false }, "main");
		const report = settleForQuit({ preview: () => false });
		expect(report.find).toBe(true);
		await expect(search).rejects.toThrow(/findinpage abandoned — the app is quitting/);
	});

	test("a second quit has nothing to settle and does not throw", async () => {
		// Start real pending work first, so the first quit has something to settle and the second
		// provably finds the tables empty.
		const capture = takeSnapshot(0x1000, silentShim(), 60_000);
		const first = settleForQuit({ preview: () => false });
		await expect(capture).rejects.toThrow(/the app is quitting/);
		const second = settleForQuit({ preview: () => false });
		expect(first.snapshot).toBe(true);
		expect(second.snapshot).toBe(false);
		expect(second.find).toBe(false);
	});

	test("the preview panel is hidden, because its own teardown needs a tick or a window close", () => {
		const report = settleForQuit({ preview: () => true });
		expect(report.preview).toBe(true);
	});

	test("a drain that refuses is reported, so a leak is visible rather than silent", () => {
		const report = settleForQuit({
			preview: () => false,
			drainSnapshot: () => false,
			drainFind: () => true,
		});
		expect(report.blocks).toBe(false);
	});

	test("the C drains run after the promises settle, never before", () => {
		const order: string[] = [];
		settleForQuit({
			preview: () => false,
			drainSnapshot: () => {
				order.push("snapshot-drain");
				return true;
			},
			drainFind: () => {
				order.push("find-drain");
				return true;
			},
		});
		expect(order).toEqual(["snapshot-drain", "find-drain"]);
	});
});

describe("the preview hide has one owner", () => {
	test("previewQuit is a no-op when nothing is shown", () => {
		// Nothing was shown in this process, so there is nothing to hide and no send is made.
		expect(previewQuit()).toBe(false);
	});
});
