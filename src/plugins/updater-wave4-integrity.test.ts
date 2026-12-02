/**
 * Wave-4 updater trust bounds: a digest is not a publisher, the inflater caps its own output, and
 * a symlink cycle is a property of the graph rather than of one link.
 */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { validateConfig } from "@/config";
import { createUpdaterPlugin, type DownloadResult, type UpdaterFailure } from "@/plugins/updater";
import { MAX_INFLATED_BYTES, readArchive } from "@/plugins/updater-archive";
import { offlineAdapter, plugin, UPDATE_URL, writing } from "@/plugins/updater-fake";
import { buildZip } from "@/plugins/updater-zip-fixture";

/** Patch one central directory entry's uncompressed-size field (+24). */
function declare(bytes: Uint8Array, size: number, index = 0): Uint8Array {
	const copy = bytes.slice();
	const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
	let central = view.getUint32(copy.length - 22 + 16, true);
	for (let at = 0; at < index; at += 1) {
		central +=
			46 +
			view.getUint16(central + 28, true) +
			view.getUint16(central + 30, true) +
			view.getUint16(central + 32, true);
	}
	view.setUint32(central + 24, size, true);
	return copy;
}

describe("finding 8: verifying bytes is not authenticating a publisher", () => {
	test("with no pin and no opt-in, download and check refuse by name before the adapter runs", async () => {
		const adapter = offlineAdapter({
			fetchJson: async () => {
				throw new Error("an untrusted check must not fetch");
			},
			download: async () => {
				throw new Error("an untrusted download must not fetch");
			},
		});
		const commands = createUpdaterPlugin(adapter).commands;
		const download = (await commands.download({
			url: UPDATE_URL,
			sha256: "a".repeat(64),
		})) as UpdaterFailure;
		expect(download).toMatchObject({
			ok: false,
			code: "invalid-arguments",
		});
		expect(download.requires).toBe("updater.pubkey");
		expect(download.message).toContain("updater.pubkey");
		expect(download.message).toContain("updater.allowUnsigned: true");
		const checked = await commands.check({
			endpoint: UPDATE_URL,
			currentVersion: "1.0.0",
		});
		expect(checked).toMatchObject({
			available: false,
			error: { code: "invalid-arguments" },
		});
		expect(checked.error?.message).toContain("updater.allowUnsigned: true");
	});

	test("an app that explicitly opts in keeps digest-only downloads", async () => {
		const payload = "bundle-bytes";
		const result = (await plugin(writing(payload), {
			allowUnsigned: true,
		}).download({
			url: UPDATE_URL,
			sha256: createHash("sha256").update(payload).digest("hex"),
		})) as DownloadResult;
		expect(result).toMatchObject({ ok: true, bytes: payload.length });
	});

	test("a validated crust.config.ts decides whether an unsigned download is possible", async () => {
		const payload = "bundle-bytes";
		const args = {
			url: UPDATE_URL,
			sha256: createHash("sha256").update(payload).digest("hex"),
		};
		const app = (section: unknown) =>
			validateConfig({
				app: {
					id: "dev.crust.updater",
					name: "Updater",
					version: "1.0.0",
				},
				windows: [{ label: "main" }],
				updater: section,
			}).updater;
		const allowed = createUpdaterPlugin(
			writing(payload),
			app({ allowUnsigned: true }),
		).commands;
		expect(await allowed.download(args)).toMatchObject({
			ok: true,
			sha256: args.sha256,
		});
		const refused = createUpdaterPlugin(writing(payload), app({})).commands;
		expect(await refused.download(args)).toMatchObject({
			ok: false,
			code: "invalid-arguments",
			requires: "updater.pubkey",
		});
	});
});

describe("finding 18: the inflated output is bounded while it happens", () => {
	test("a small declared size cannot let a large deflate stream allocate past the cap", () => {
		const bytes = buildZip([
			{ name: "Notes.app/", mode: 0o755 },
			{
				name: "Notes.app/Contents/blob.txt",
				body: "a".repeat(1_000_000),
				deflate: true,
			},
		]);
		const hostile = declare(bytes, 10, 1);
		expect(() => readArchive(bytes, 2_000_000)).not.toThrow();
		expect(() => readArchive(hostile, 64 * 1024)).toThrow(/output limit/);
		expect(() => readArchive(hostile, 64 * 1024)).not.toThrow(/directory declares/);
		expect(MAX_INFLATED_BYTES).toBeGreaterThan(64 * 1024);
	});
});

describe("finding 19: symlink cycles are a graph", () => {
	test("two links that point at each other's directory are refused", () => {
		const bytes = buildZip([
			{ name: "Notes.app/", mode: 0o755 },
			{ name: "Notes.app/A/", mode: 0o755 },
			{ name: "Notes.app/A/link", link: "../B" },
			{ name: "Notes.app/B/", mode: 0o755 },
			{ name: "Notes.app/B/link", link: "../A" },
		]);
		expect(() => readArchive(bytes)).toThrow(/symlink cycle/);
	});

	test("a branched cycle is refused, not just a two-link loop", () => {
		const bytes = buildZip([
			{ name: "Notes.app/", mode: 0o755 },
			{ name: "Notes.app/A/", mode: 0o755 },
			{ name: "Notes.app/A/link", link: "../B" },
			{ name: "Notes.app/A/other", link: "../C" },
			{ name: "Notes.app/B/", mode: 0o755 },
			{ name: "Notes.app/B/link", link: "../A" },
			{ name: "Notes.app/C/", mode: 0o755 },
			{ name: "Notes.app/C/link", link: "../A" },
		]);
		expect(() => readArchive(bytes)).toThrow(/symlink cycle/);
	});
});
