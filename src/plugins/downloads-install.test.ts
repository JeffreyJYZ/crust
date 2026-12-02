/** A native install that throws must not leave `installed` set with no delegate behind it. */

import { describe, expect, test } from "bun:test";

import { type DownloadsAdapter } from "./downloads-types.ts";
import { DOWNLOADS_ROOT, fakeDownloads, recorder } from "./downloads-fake.ts";
import { createDownloadsPlugin } from "./downloads.ts";

describe("downloads delegate installation", () => {
	test("a thrown native install is retried on the next command", async () => {
		const { adapter } = fakeDownloads();
		let installs = 0;
		const failing: DownloadsAdapter = {
			...adapter,
			install(directory, handler) {
				installs++;
				if (installs === 1) throw new Error("no delegate could be built");
				adapter.install(directory, handler);
			},
		};
		const plugin = createDownloadsPlugin(failing, { root: DOWNLOADS_ROOT });
		const { ctx } = recorder();
		await expect(plugin.commands.list({}, ctx)).rejects.toThrow("no delegate could be built");
		expect(installs).toBe(1);
		expect(await plugin.commands.list({}, ctx)).toMatchObject({ ok: true });
		expect(installs).toBe(2);
	});
});
