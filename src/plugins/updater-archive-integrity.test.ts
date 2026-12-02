/**
 * `crust:updater`'s archive-integrity refusals: a rewritten zip fails its receipt half, a zip-slip entry is
 * refused by name before anything is written, an artifact no download produced is unverified, and a
 * `.zip`-named file that is not a zip keeps the file path it always had. Split from
 * `updater-archive-install.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { DownloadResult, UpdaterFailure } from "@/plugins/updater";
import {
	bundle,
	executableOf,
	offlineAdapter,
	plugin,
	scratch,
	shipping,
	UPDATE_URL,
	writing,
} from "@/plugins/updater-fake";
import { buildZip, bundleZip } from "@/plugins/updater-zip-fixture";

const MARKER = join("Contents", "marker.txt");

function digestOf(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

describe("updater archive integrity", () => {
	test("the archive half of the receipt is re-checked, so a rewritten zip is refused", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "old");
			const zip = bundleZip();
			const commands = plugin(shipping(zip), {}, executableOf(appPath));
			const download = (await commands.download({
				url: UPDATE_URL,
				sha256: digestOf(zip),
			})) as DownloadResult;
			const archive = download.archive?.path ?? "";
			await writeFile(archive, buildZip([{ name: "Notes.app/", mode: 0o755 }]));
			const result = (await commands.install({
				path: download.path,
				appPath,
			})) as UpdaterFailure;
			expect(result).toMatchObject({
				ok: false,
				code: "hash-mismatch",
				path: archive,
			});
			expect(result.message).toContain("the archive");
			expect(await readFile(join(appPath, MARKER), "utf8")).toBe("old");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("a zip-slip entry is refused by name, before anything is written", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "old");
			const slip = buildZip([
				{ name: "Notes.app/", mode: 0o755 },
				{ name: "Notes.app/Contents/marker.txt", body: "new" },
				{ name: "../evil.txt", body: "pwned" },
			]);
			const commands = plugin(shipping(slip), {}, executableOf(appPath));
			const result = (await commands.download({
				url: UPDATE_URL,
				sha256: digestOf(slip),
			})) as UpdaterFailure;
			expect(result).toMatchObject({
				ok: false,
				code: "invalid-archive",
			});
			expect(result.message).toContain('"../evil.txt" that climbs out with ".."');
			expect(result.message).toContain("Notes.app.zip");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("a bundle no download produced is still unverified-artifact", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "old");
			const dropped = await bundle(dir, "Notes-new.app", "new");
			const result = (await plugin(offlineAdapter(), {}, executableOf(appPath)).install({
				path: dropped,
				appPath,
			})) as UpdaterFailure;
			expect(result).toMatchObject({
				ok: false,
				code: "unverified-artifact",
				path: dropped,
			});
			expect(await readFile(join(appPath, MARKER), "utf8")).toBe("old");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("a .zip-named file that is not a zip keeps the file path it always had", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "old");
			const payload = "not a zip at all";
			const commands = plugin(writing(payload), {}, executableOf(appPath));
			const result = (await commands.download({
				url: UPDATE_URL,
				sha256: createHash("sha256").update(payload).digest("hex"),
			})) as DownloadResult;
			expect(result.archive).toBeUndefined();
			expect(result.path.endsWith("Notes.app.zip")).toBe(true);
			expect(await commands.install({ path: result.path, appPath })).toMatchObject({
				ok: false,
				code: "not-an-app-bundle",
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
