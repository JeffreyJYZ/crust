/**
 * Malformed filters are the caller's mistake. Both panels validate before any
 * native half runs, so a page cannot turn a bad filter into a thrown C string
 * error or a silently different filter list.
 */
import { describe, expect, test } from "bun:test";
import {
	createDialogPlugin,
	type OpenPanelOptions,
	type SavePanelOptions,
} from "@/plugins/dialog.ts";

const plugin = () =>
	createDialogPlugin({
		async pickOpen() {
			return { paths: [] };
		},
		async pickSave() {
			return { paths: [] };
		},
	});

describe("dialog filter validation", () => {
	test("a filter with no name or extensions is bad-request, not a native throw", async () => {
		const bad = { filters: [{}] } as unknown as OpenPanelOptions;
		const answer = plugin().commands.openPanel(bad);
		await expect(answer).rejects.toMatchObject({ code: "bad-request" });
	});

	test("a string extensions value is bad-request, not iterated character by character", async () => {
		const bad = {
			filters: [{ name: "Text", extensions: "txt" }],
		} as unknown as OpenPanelOptions;
		await expect(plugin().commands.openPanel(bad)).rejects.toMatchObject({
			code: "bad-request",
		});
	});

	test("a name carrying a wire delimiter is bad-request", async () => {
		const bad = {
			filters: [{ name: "A|B", extensions: ["txt"] }],
		} as unknown as OpenPanelOptions;
		await expect(plugin().commands.openPanel(bad)).rejects.toMatchObject({
			code: "bad-request",
		});
	});

	test("an extension carrying a wire delimiter is bad-request", async () => {
		const bad = {
			filters: [{ name: "Text", extensions: ["tx;t"] }],
		} as unknown as OpenPanelOptions;
		await expect(plugin().commands.openPanel(bad)).rejects.toMatchObject({
			code: "bad-request",
		});
	});

	test("savePanel rejects a malformed filter too", async () => {
		const bad = { filters: [{}] } as unknown as SavePanelOptions;
		await expect(plugin().commands.savePanel(bad)).rejects.toMatchObject({
			code: "bad-request",
		});
	});

	test("a valid filter still forwards unchanged", async () => {
		let seen: unknown;
		const withSpy = createDialogPlugin({
			async pickOpen(options) {
				seen = options;
				return { paths: [] };
			},
		});
		const options: OpenPanelOptions = {
			filters: [{ name: "Text", extensions: ["txt", "md"] }],
		};
		await withSpy.commands.openPanel(options);
		expect(seen).toEqual(options);
	});
});
