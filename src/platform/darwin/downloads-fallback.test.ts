/** The 1,000-candidate fallback still refuses a path that is already on disk. */

import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { uniquePath } from "./downloads.ts";

test("the timestamp fallback never returns an existing file", () => {
	const directory = mkdtempSync(join(tmpdir(), "crust-downloads-fallback-"));
	const realNow = Date.now;
	Date.now = () => 1700000000000;
	try {
		const stem = "fallback-probe";
		const name = `${stem}.bin`;
		writeFileSync(join(directory, name), "base");
		for (let taken = 1; taken < 1000; taken++) {
			writeFileSync(join(directory, `${stem} (${taken}).bin`), "taken");
		}
		const planted = join(directory, `${stem} (1700000000000).bin`);
		writeFileSync(planted, "planted");
		const chosen = uniquePath(directory, name);
		expect(chosen).not.toBe(planted);
		expect(existsSync(chosen)).toBe(false);
	} finally {
		Date.now = realNow;
		rmSync(directory, { recursive: true, force: true });
	}
});
