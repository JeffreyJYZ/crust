/**
 * `browser.back` and `browser.forward` through the fake adapter: the two answers a page has to tell
 * apart are "it moved" and "there is nothing there", and the second is a typed failure rather than a
 * click that quietly does nothing.
 */
import { describe, expect, test } from "bun:test";
import { createBrowserPlugin } from "@/plugins/browser";
import { ALLOWED, BOUNDS, collector, FakeBrowser } from "@/plugins/browser-fake";

describe("browser history", () => {
	/** One open surface, with the history flags the fake's own store carries. */
	function opened(fake: FakeBrowser) {
		const plugin = createBrowserPlugin({ origins: [ALLOWED] }, fake);
		plugin.commands.open(
			{ label: "docs", url: `${ALLOWED}/`, bounds: BOUNDS },
			collector().ctx,
		);
		return plugin;
	}

	test("back and forward step the surface and answer moved", () => {
		const fake = new FakeBrowser();
		const plugin = opened(fake);
		const state = fake.state_["docs"];
		expect(state).toBeDefined();
		if (state === undefined) return;
		state.canGoBack = true;
		state.canGoForward = true;
		expect(plugin.commands.back({ label: "docs" }, collector().ctx)).toEqual({
			ok: true,
			moved: true,
		});
		expect(plugin.commands.forward({ label: "docs" }, collector().ctx)).toEqual({
			ok: true,
			moved: true,
		});
	});

	/** An empty history is a typed failure: a page can tell "no history" from "it worked". */
	test("an empty history is a handler-error naming the command", () => {
		const plugin = opened(new FakeBrowser());
		const answers = [
			["back", plugin.commands.back({ label: "docs" }, collector().ctx)] as const,
			["forward", plugin.commands.forward({ label: "docs" }, collector().ctx)] as const,
		];
		for (const [command, answer] of answers) {
			expect(answer).toMatchObject({ ok: false, code: "handler-error" });
			expect((answer as { message: string }).message).toContain(`browser.${command}:`);
		}
	});

	test("an unknown surface is not-found", () => {
		const plugin = opened(new FakeBrowser());
		expect(plugin.commands.back({ label: "gone" }, collector().ctx)).toMatchObject({
			ok: false,
			code: "not-found",
		});
	});

	test("a missing label argument is a bad-request, not a motion", () => {
		const plugin = opened(new FakeBrowser());
		expect(plugin.commands.forward({}, collector().ctx)).toMatchObject({
			ok: false,
			code: "bad-request",
		});
	});
});
