/**
 * The clipboard image race needs no pasteboard: a fake native binding changes
 * the reported size between reads, so the retry and failure paths are proven
 * without touching the user's clipboard.
 */

import { describe, expect, test } from "bun:test";
import {
	IMAGE_READ_RACE_MESSAGE,
	MAX_IMAGE_READS,
} from "@/platform/darwin/clipboard-image-race.ts";
import {
	darwinClipboardAdapter,
	IMAGE_CHUNK,
	type ClipboardShim,
} from "@/platform/darwin/clipboard.ts";
import { createClipboardPlugin } from "@/plugins/clipboard.ts";

/** A shim that answers as told, so no case needs AppKit. */
function shim(overrides: Partial<ClipboardShim> = {}): ClipboardShim {
	return {
		available: () => true,
		read: () => 0,
		write: () => 1,
		readImage: () => 0,
		writeImage: () => 1,
		...overrides,
	};
}

describe("clipboard image read race", () => {
	test("a larger second read retries at the new size and returns every byte", () => {
		const full = new Uint8Array(IMAGE_CHUNK + 200).fill(9);
		const sizes: number[] = [];
		let calls = 0;
		const adapter = darwinClipboardAdapter(
			shim({
				readImage: (into) => {
					sizes.push(into.length);
					calls++;
					if (calls === 1) {
						into.fill(7, 0, IMAGE_CHUNK + 10);
						return IMAGE_CHUNK + 10;
					}
					if (calls === 2) return full.length;
					into.set(full.subarray(0, Math.min(full.length, into.length)));
					return full.length;
				},
			}),
		);
		const png = adapter.readImage();
		expect(png?.length).toBe(full.length);
		expect(png?.[full.length - 1]).toBe(9);
		expect(sizes).toEqual([IMAGE_CHUNK, IMAGE_CHUNK + 10, full.length]);
		expect(calls).toBe(3);
	});

	test("a clipboard that keeps growing fails by name, never by clipping", () => {
		let calls = 0;
		const adapter = darwinClipboardAdapter(
			shim({
				readImage: (into) => {
					calls++;
					return into.length + 1;
				},
			}),
		);
		expect(() => adapter.readImage()).toThrow(IMAGE_READ_RACE_MESSAGE);
		expect(calls).toBe(MAX_IMAGE_READS);
	});

	test("the named failure reaches the plugin as a typed handler-error", async () => {
		let calls = 0;
		const adapter = darwinClipboardAdapter(
			shim({
				readImage: (into) => {
					calls++;
					return into.length + 1;
				},
			}),
		);
		const plugin = createClipboardPlugin(adapter);
		const answer = await plugin.commands.readImage();
		expect(answer).toEqual({
			ok: false,
			code: "handler-error",
			message: IMAGE_READ_RACE_MESSAGE,
		});
		expect(calls).toBe(MAX_IMAGE_READS);
	});

	test("a read reporting fewer bytes than the buffer returns just those bytes", () => {
		const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);
		const adapter = darwinClipboardAdapter(
			shim({
				readImage: (into) => {
					into.set(bytes);
					return bytes.length;
				},
			}),
		);
		expect(adapter.readImage()).toEqual(bytes);
	});

	test("an empty second read is an empty pasteboard, not a retry", () => {
		let calls = 0;
		const adapter = darwinClipboardAdapter(
			shim({
				readImage: () => {
					calls++;
					return calls === 1 ? IMAGE_CHUNK + 1 : 0;
				},
			}),
		);
		expect(adapter.readImage()).toEqual(new Uint8Array(0));
		expect(calls).toBe(2);
	});
});
