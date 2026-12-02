/** A symlink cycle is refused by `download` as an invalid archive, and leaves no temp dir behind. */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";

import type { UpdaterFailure } from "@/plugins/updater";
import { plugin, shipping, UPDATE_URL } from "@/plugins/updater-fake";
import { buildZip } from "@/plugins/updater-zip-fixture";

describe("finding 19: a cycle never reaches extraction", () => {
	test("download refuses a mutual cycle as invalid-archive and removes its directory", async () => {
		const bytes = buildZip([
			{ name: "Notes.app/", mode: 0o755 },
			{ name: "Notes.app/A/", mode: 0o755 },
			{ name: "Notes.app/A/link", link: "../B" },
			{ name: "Notes.app/B/", mode: 0o755 },
			{ name: "Notes.app/B/link", link: "../A" },
		]);
		let made = "";
		const adapter = shipping(bytes);
		const download = adapter.download;
		adapter.download = async (url, directory) => {
			made = directory;
			return await download(url, directory);
		};
		const result = (await plugin(adapter).download({
			url: UPDATE_URL,
			sha256: createHash("sha256").update(bytes).digest("hex"),
		})) as UpdaterFailure;
		expect(result).toMatchObject({ ok: false, code: "invalid-archive" });
		expect(result.message).toContain("symlink cycle");
		expect(made).not.toBe("");
		await expect(stat(made)).rejects.toMatchObject({ code: "ENOENT" });
	});
});
