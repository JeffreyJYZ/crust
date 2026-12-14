/**
 * The darwin adapter's `update` and insets open, with the native calls faked. What only this layer
 * can prove: the content view is passed to the insets call, the autoresizing mask is set for both
 * views, and a hidden surface is still in the store (state answers, close tears it down).
 */
import { describe, expect, test } from "bun:test";
import { darwinBrowserAdapter } from "./browser";
import { bounds, FakeNative, ports } from "./browser-adapter-fixture.ts";

const INSETS = { top: 8, right: 16, bottom: 24, left: 32 };
const URL = "http://[IP_ADDRESS]:4321/";

describe("darwinBrowserAdapter insets and update", () => {
	test("open with insets resolves against the content view and sets the mask", () => {
		const native = new FakeNative();
		const adapter = darwinBrowserAdapter(ports(native));
		expect(adapter.open({ label: "docs", url: URL, insets: INSETS })).toEqual({
			ok: true,
			label: "docs",
		});
		expect(native.calls).toContain("insets:100:400:300:8,16,24,32");
		expect(native.calls).toContain("autoresize:100:18");
		expect(native.calls).toContain("autoresize:400:18");
	});

	test("update with insets re-resolves against the same content view", () => {
		const native = new FakeNative();
		const adapter = darwinBrowserAdapter(ports(native));
		adapter.open({ label: "docs", url: URL, bounds });
		expect(adapter.update("docs", { insets: INSETS })).toEqual({ ok: true });
		expect(native.calls).toContain("insets:100:400:300:8,16,24,32");
	});

	test("update with bounds clears the mask and writes both frames", () => {
		const native = new FakeNative();
		const adapter = darwinBrowserAdapter(ports(native));
		adapter.open({ label: "docs", url: URL, insets: INSETS });
		native.calls.length = 0;
		expect(adapter.update("docs", { bounds: { x: 1, y: 2, width: 3, height: 4 } })).toEqual({
			ok: true,
		});
		expect(native.calls).toContain("autoresize:100:0");
		expect(native.calls).toContain("autoresize:400:0");
		expect(native.calls).toContain("frame:100:1,2,3,4");
		expect(native.calls).toContain("frame:400:0,0,3,4");
	});

	test("visible false hides the host, visible true restores it", () => {
		const native = new FakeNative();
		const adapter = darwinBrowserAdapter(ports(native));
		adapter.open({ label: "docs", url: URL, bounds });
		expect(adapter.update("docs", { visible: false })).toEqual({ ok: true });
		expect(adapter.update("docs", { visible: true })).toEqual({ ok: true });
		expect(native.calls).toContain("hidden:100:1");
		expect(native.calls).toContain("hidden:100:0");
	});

	test("a hidden surface still answers state and closes", () => {
		const native = new FakeNative();
		const adapter = darwinBrowserAdapter(ports(native));
		adapter.open({ label: "docs", url: URL, bounds });
		adapter.update("docs", { visible: false });
		expect(adapter.state("docs")).toMatchObject({ ok: true, title: "Remote Title" });
		expect(adapter.close("docs")).toEqual({ ok: true, closed: true });
		expect(adapter.state("docs")).toMatchObject({ ok: false, code: "not-found" });
	});

	test("an unknown label is not-found", () => {
		const native = new FakeNative();
		const adapter = darwinBrowserAdapter(ports(native));
		expect(adapter.update("gone", { visible: false })).toMatchObject({
			ok: false,
			code: "not-found",
		});
	});
});
