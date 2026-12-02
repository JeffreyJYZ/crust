/**
 * C-3: `uniquePath` reserves a distinct name for the delegate's ASK, but the plugin stores whatever
 * `text` the adapter reports on `finished`. A non-Darwin adapter, or a reservation that lost a race,
 * can hand two rows the same path — and `path` is the only handle to the file, so the second download
 * becomes unreachable and a later `cancel` is ambiguous. The plugin now refuses the duplicate.
 */

import { describe, expect, test } from "bun:test";
import { createDownloadsPlugin } from "./downloads.ts";
import { DOWNLOADS_ROOT, fakeDownloads, recorder } from "./downloads-fake.ts";

describe("a duplicate destination path", () => {
	test("the second finished row is failed and named, not silently given the same path", async () => {
		const { adapter, emit } = fakeDownloads();
		const { ctx, events } = recorder();
		const plugin = createDownloadsPlugin(adapter, { root: DOWNLOADS_ROOT });
		const same = "/tmp/same.bin";
		await plugin.commands.start({ url: "https://crust.dev/a.zip" }, ctx);
		emit({ kind: "finished", id: "dl-1", text: same });
		await plugin.commands.start({ url: "https://crust.dev/b.zip" }, ctx);
		emit({ kind: "finished", id: "dl-2", text: same });
		const rows = (await plugin.commands.list({}, ctx)) as {
			ok: true;
			directory: string;
			downloads: Array<{
				id: string;
				path: string;
				status: string;
				error?: string;
			}>;
		};
		const paths = rows.downloads.map((entry) => entry.path).filter((path) => path.length > 0);
		expect(new Set(paths).size).toBe(paths.length);
		expect(rows.downloads.find((entry) => entry.id === "dl-2")).toMatchObject({
			status: "failed",
			error: `duplicate-destination: ${same}`,
		});
		expect(events.some((e) => e.event === "download:failed")).toBe(true);
	});
});
