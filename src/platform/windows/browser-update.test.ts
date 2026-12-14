/**
 * The Windows adapter's `update` and insets open, with the platform calls faked. What only this
 * layer can prove: the parent HWND is passed to the insets call, a hidden child is still in the
 * store (state answers, close ends it), and an absolute move clears the margins.
 */
import { describe, expect, test } from "bun:test";
import { windowsBrowserAdapter } from "./browser";
import { BOUNDS, FakePorts, STATE } from "./browser-fake";

const INSETS = { top: 8, right: 16, bottom: 24, left: 32 };

describe("windowsBrowserAdapter insets and update", () => {
	test("open with insets places the child against the parent", () => {
		const fake = new FakePorts();
		const adapter = windowsBrowserAdapter(fake);
		expect(adapter.open({ label: "docs", url: STATE.url, insets: INSETS })).toEqual({
			ok: true,
			label: "docs",
		});
		expect(fake.calls).toContain("insets:300:200:8,16,24,32");
	});

	test("update with insets re-resolves against the same parent", () => {
		const fake = new FakePorts();
		const adapter = windowsBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		expect(adapter.update("docs", { insets: INSETS })).toEqual({ ok: true });
		expect(fake.calls).toContain("insets:300:200:8,16,24,32");
	});

	test("update with bounds moves the child", () => {
		const fake = new FakePorts();
		const adapter = windowsBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, insets: INSETS });
		expect(adapter.update("docs", { bounds: BOUNDS })).toEqual({ ok: true });
		expect(fake.calls).toContain("move:300:10,20,640,400");
	});

	test("visible false hides the child and true restores it", () => {
		const fake = new FakePorts();
		const adapter = windowsBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		expect(adapter.update("docs", { visible: false })).toEqual({ ok: true });
		expect(adapter.update("docs", { visible: true })).toEqual({ ok: true });
		expect(fake.calls).toContain("visible:300:0");
		expect(fake.calls).toContain("visible:300:1");
	});

	test("a hidden surface still answers state and closes", () => {
		const fake = new FakePorts();
		const adapter = windowsBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		adapter.update("docs", { visible: false });
		expect(adapter.state("docs")).toMatchObject({ ok: true, title: "Remote Title" });
		expect(adapter.close("docs")).toEqual({ ok: true, closed: true });
		expect(adapter.state("docs")).toMatchObject({ ok: false, code: "not-found" });
	});

	test("an unknown label is not-found", () => {
		const fake = new FakePorts();
		const adapter = windowsBrowserAdapter(fake);
		expect(adapter.update("gone", { visible: false })).toMatchObject({
			ok: false,
			code: "not-found",
		});
	});
});
