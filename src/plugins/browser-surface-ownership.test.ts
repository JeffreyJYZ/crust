/**
 * B2: `browser.navigate`/`state`/`setBounds`/`close`/`capture` acted on the label the body named,
 * against surfaces the platform keys by that same label, so a page could retarget or close another
 * window's surface. The plugin now records which window opened a surface and refuses a foreign one.
 *
 * B5: that owner comes from `ctx.owner` — the label bound to the presenting credential — and never
 * from `ctx.window`, the page's routing hint.
 */
import { describe, expect, test } from "bun:test";
import { createBrowserPlugin } from "./browser.ts";
import { ALLOWED, BOUNDS, collector, FakeBrowser } from "./browser-fake.ts";
import type { PluginContext } from "./define.ts";

/** Two windows, each with its own credential-bound owner and its own presenting token. */
const worker: PluginContext = {
	...collector().ctx,
	window: "worker",
	owner: "worker",
	pageId: "worker-document-token",
};
const admin: PluginContext = {
	...collector().ctx,
	window: "admin",
	owner: "admin",
	pageId: "admin-document-token",
};

function opened(): {
	fake: FakeBrowser;
	plugin: ReturnType<typeof createBrowserPlugin>;
} {
	const fake = new FakeBrowser();
	const plugin = createBrowserPlugin({ origins: [ALLOWED] }, fake);
	plugin.commands.open({ label: "docs", url: `${ALLOWED}/page`, bounds: BOUNDS }, admin);
	return { fake, plugin };
}

describe("browser surface ownership", () => {
	test("another window cannot navigate a surface it did not open", () => {
		const { fake, plugin } = opened();
		expect(
			plugin.commands.navigate({ label: "docs", url: `${ALLOWED}/next` }, worker),
		).toMatchObject({ ok: false, code: "not-found" });
		expect(fake.frames).toEqual([]);
		expect(fake.state_["docs"]?.url).toBe(`${ALLOWED}/page`);
	});

	test("another window cannot read, move or close it", () => {
		const { fake, plugin } = opened();
		expect(plugin.commands.state({ label: "docs" }, worker)).toMatchObject({
			ok: false,
			code: "not-found",
		});
		expect(plugin.commands.setBounds({ label: "docs", bounds: BOUNDS }, worker)).toMatchObject({
			ok: false,
			code: "not-found",
		});
		expect(plugin.commands.close({ label: "docs" }, worker)).toMatchObject({
			ok: false,
			code: "not-found",
		});
		expect(fake.frames).toEqual([]);
		expect(fake.closed).toEqual([]);
	});

	test("the window that opened it still reaches it", () => {
		const { fake, plugin } = opened();
		expect(plugin.commands.state({ label: "docs" }, admin)).toMatchObject({
			ok: true,
			url: `${ALLOWED}/page`,
		});
		expect(
			plugin.commands.navigate({ label: "docs", url: `${ALLOWED}/next` }, admin),
		).toMatchObject({ ok: true, loaded: true });
		expect(fake.state_["docs"]?.url).toBe(`${ALLOWED}/next`);
	});

	test("a routing hint is not an owner: naming another window changes nothing", () => {
		const { plugin } = opened();
		// The hint says admin, the credential says worker. The credential decides (B5).
		const spoofed: PluginContext = {
			...collector().ctx,
			window: "admin",
			owner: "worker",
			pageId: "worker-document-token",
		};
		expect(plugin.commands.state({ label: "docs" }, spoofed)).toMatchObject({
			ok: false,
			code: "not-found",
		});
	});

	test("a host call with no credential still reaches a surface", () => {
		const { plugin } = opened();
		// No `pageId` means the host: no credential was presented, so there is nothing to bound.
		const host: PluginContext = { ...collector().ctx };
		expect(plugin.commands.state({ label: "docs" }, host)).toMatchObject({
			ok: true,
			url: `${ALLOWED}/page`,
		});
	});

	test("an unlabelled credential does not grant every surface", () => {
		const { plugin } = opened();
		// A page with a token bound to no label still presented a credential, so it is not the host.
		const anonymous: PluginContext = {
			...collector().ctx,
			pageId: "unlabelled-credential",
		};
		expect(plugin.commands.state({ label: "docs" }, anonymous)).toMatchObject({
			ok: false,
			code: "not-found",
		});
	});

	test("a closed and reopened label belongs to the new opener", () => {
		const { plugin } = opened();
		expect(plugin.commands.close({ label: "docs" }, admin)).toMatchObject({
			ok: true,
		});
		plugin.commands.open({ label: "docs", url: `${ALLOWED}/page`, bounds: BOUNDS }, worker);
		expect(plugin.commands.state({ label: "docs" }, admin)).toMatchObject({
			ok: false,
			code: "not-found",
		});
		expect(plugin.commands.state({ label: "docs" }, worker)).toMatchObject({
			ok: true,
		});
	});
});
