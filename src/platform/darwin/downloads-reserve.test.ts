/** A settled download releases its destination reservation, so a long session cannot grow the set. */

import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { darwinDownloadsAdapter, uniquePath } from "./downloads.ts";
import { fakeDownloads } from "./webview-target-fixture.ts";

test("a finished download gives its reserved name back", () => {
	const directory = mkdtempSync(join(tmpdir(), "crust-downloads-reserve-"));
	try {
		const { unit } = fakeDownloads();
		const withText = {
			...unit,
			symbols: { ...unit.symbols, dl_text_copy: () => "report.zip" },
		};
		let invoke!: (token: number | bigint, kind: number) => void;
		const adapter = darwinDownloadsAdapter(
			{
				webview: () => 1,
				callback: (fn) => {
					invoke = fn;
					return { ptr: 1 } as never;
				},
			},
			() => withText,
		);
		adapter.install(directory, () => {});
		adapter.start("https://example.test/report.zip", "dl-1");
		invoke(7, 0); // DL_ASK: choose the destination and reserve it.
		expect(basename(uniquePath(directory, "report.zip"))).toBe("report (1).zip");
		invoke(7, 1); // DL_FINISHED: the reservation is released before the sink reports it.
		expect(basename(uniquePath(directory, "report.zip"))).toBe("report.zip");
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
