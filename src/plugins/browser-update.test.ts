/**
 * `browser.update` and the `insets` open form, driven through the plugin with a fake adapter. The
 * rules a window cannot prove: exactly one geometry form, the owner check on a hidden surface, and
 * that a hidden surface is still in the store (state answers, close tears it down).
 */
import { describe, expect, test } from "bun:test";
import { createBrowserPlugin } from "./browser";
import { ALLOWED, BOUNDS, collector, FakeBrowser } from "./browser-fake";
import type { PluginContext } from "./define";

const INSETS = { top: 8, right: 16, bottom: 24, left: 32 };

function ctx(owner: string, page: string): PluginContext {
	return { ...collector().ctx, owner, pageId: page };
}

function opened() {
	const fake = new FakeBrowser();
	const plugin = createBrowserPlugin({ origins: [ALLOWED] }, fake);
	plugin.commands.open({ label: "docs", url: `${ALLOWED}/`, bounds: BOUNDS }, ctx("main", "p"));
	return { fake, plugin };
}

describe("browser.open insets", () => {
	test("insets reach the adapter and no bounds do", () => {
		const fake = new FakeBrowser();
		const plugin = createBrowserPlugin({ origins: [ALLOWED] }, fake);
		expect(
			plugin.commands.open(
				{ label: "docs", url: `${ALLOWED}/`, insets: INSETS },
				ctx("main", "p"),
			),
		).toEqual({ ok: true, label: "docs" });
		expect(fake.opened[0]?.insets).toEqual(INSETS);
		expect(fake.opened[0]?.bounds).toBeUndefined();
	});

	test("both geometry forms are the caller's error", () => {
		const fake = new FakeBrowser();
		const plugin = createBrowserPlugin({ origins: [ALLOWED] }, fake);
		const answer = plugin.commands.open(
			{ label: "docs", url: `${ALLOWED}/`, bounds: BOUNDS, insets: INSETS },
			ctx("main", "p"),
		);
		expect(answer).toMatchObject({ ok: false, code: "bad-request" });
		expect((answer as { message: string }).message).toContain("exactly one");
		expect(fake.opened).toEqual([]);
	});

	test("neither geometry form is refused by name", () => {
		const fake = new FakeBrowser();
		const plugin = createBrowserPlugin({ origins: [ALLOWED] }, fake);
		const answer = plugin.commands.open(
			{ label: "docs", url: `${ALLOWED}/` },
			ctx("main", "p"),
		);
		expect(answer).toMatchObject({ ok: false, code: "bad-request" });
		expect((answer as { message: string }).message).toContain("bounds or insets");
	});

	test("a negative margin is refused", () => {
		const fake = new FakeBrowser();
		const plugin = createBrowserPlugin({ origins: [ALLOWED] }, fake);
		expect(
			plugin.commands.open(
				{ label: "docs", url: `${ALLOWED}/`, insets: { ...INSETS, top: -1 } },
				ctx("main", "p"),
			),
		).toMatchObject({ ok: false, code: "bad-request" });
	});
});

describe("browser.update", () => {
	test("insets, bounds and visibility each reach the adapter", () => {
		const { fake, plugin } = opened();
		expect(plugin.commands.update({ label: "docs", insets: INSETS }, ctx("main", "p"))).toEqual(
			{ ok: true },
		);
		expect(plugin.commands.update({ label: "docs", bounds: BOUNDS }, ctx("main", "p"))).toEqual(
			{
				ok: true,
			},
		);
		expect(plugin.commands.update({ label: "docs", visible: false }, ctx("main", "p"))).toEqual(
			{ ok: true },
		);
		expect(fake.updates).toEqual([
			{ label: "docs", patch: { insets: INSETS } },
			{ label: "docs", patch: { bounds: BOUNDS } },
			{ label: "docs", patch: { visible: false } },
		]);
		expect(fake.hidden).toEqual(["docs"]);
	});

	test("an empty patch and an ambiguous one are both refused", () => {
		const { plugin } = opened();
		expect(plugin.commands.update({ label: "docs" }, ctx("main", "p"))).toMatchObject({
			ok: false,
			code: "bad-request",
		});
		expect(
			plugin.commands.update(
				{ label: "docs", bounds: BOUNDS, insets: INSETS },
				ctx("main", "p"),
			),
		).toMatchObject({ ok: false, code: "bad-request" });
		expect(
			plugin.commands.update({ label: "docs", visible: "yes" }, ctx("main", "p")),
		).toMatchObject({ ok: false, code: "bad-request" });
	});

	test("an unknown label is not-found", () => {
		const { plugin } = opened();
		expect(
			plugin.commands.update({ label: "gone", visible: false }, ctx("main", "p")),
		).toMatchObject({ ok: false, code: "not-found" });
	});

	test("another window cannot update a surface it did not open", () => {
		const { fake, plugin } = opened();
		expect(
			plugin.commands.update({ label: "docs", visible: false }, ctx("worker", "q")),
		).toMatchObject({ ok: false, code: "not-found" });
		expect(fake.updates).toEqual([]);
		expect(fake.hidden).toEqual([]);
	});

	test("a hidden surface still answers state and still closes", () => {
		const { fake, plugin } = opened();
		plugin.commands.update({ label: "docs", visible: false }, ctx("main", "p"));
		expect(plugin.commands.state({ label: "docs" }, ctx("main", "p"))).toMatchObject({
			ok: true,
			title: "Remote Title",
		});
		expect(plugin.commands.close({ label: "docs" }, ctx("main", "p"))).toEqual({
			ok: true,
			closed: true,
		});
		expect(fake.closed).toEqual(["docs"]);
	});

	test("without an adapter update is not-implemented", () => {
		const plugin = createBrowserPlugin({ origins: [ALLOWED] });
		expect(
			plugin.commands.update({ label: "docs", visible: false }, ctx("main", "p")),
		).toMatchObject({
			ok: false,
			code: "not-implemented",
			requires: "WKWebView, WebView2 or WebKitGTK",
		});
	});
});
