/**
 * `window.capture`'s flat-pixel rules. The state measured in the fullscreen probe: WebKit answered, but
 * the view had never composited, so the PNG is one flat colour. Pixels alone cannot say that — a visible
 * page that draws one flat colour looks identical — so the platform facts travel with the picture. Split
 * from `window-capture.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { createWindowPlugin } from "./window.ts";
import { FAKE_CAPTURE_PNG, fakeAdapter } from "./window-fake.ts";

const flatFromNeverComposited = {
	width: 960,
	height: 640,
	scale: 2,
	png: FAKE_CAPTURE_PNG,
	flat: true,
	composited: false,
};

describe("window.capture on a flat picture", () => {
	test("a flat picture from a view that never composited is no-picture, not ok", async () => {
		const adapter = fakeAdapter();
		const plugin = createWindowPlugin({
			...adapter,
			capture: async () => flatFromNeverComposited,
		});

		const answer = await plugin.commands.capture({ label: "main" });
		expect(answer).toMatchObject({
			ok: false,
			code: "no-picture",
			label: "main",
		});
		if (answer.ok !== false || answer.code !== "no-picture") throw new Error("unreachable");
		expect(answer.message).toContain("answered the snapshot with no image");
	});

	test("one flat colour from a composited page is still a picture", async () => {
		const adapter = fakeAdapter();
		const plugin = createWindowPlugin({
			...adapter,
			capture: async () => ({
				...flatFromNeverComposited,
				composited: true,
			}),
		});

		expect(await plugin.commands.capture({ label: "main" })).toMatchObject({
			ok: true,
			label: "main",
			png: FAKE_CAPTURE_PNG,
		});
	});

	test("a platform that reports no composited fact is not refused on pixels alone", async () => {
		const adapter = fakeAdapter();
		const { composited: _unreported, ...withoutFact } = flatFromNeverComposited;
		const plugin = createWindowPlugin({
			...adapter,
			capture: async () => withoutFact,
		});

		expect(await plugin.commands.capture({ label: "main" })).toMatchObject({
			ok: true,
			label: "main",
		});
	});
});
