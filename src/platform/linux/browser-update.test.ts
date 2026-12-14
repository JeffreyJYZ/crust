/**
 * The Linux adapter's `update` and insets open, with the platform calls faked. What only this
 * layer can prove: the container box is passed to the insets call, a hidden view is still in the
 * store (state answers, close ends it), and an absolute place still reaches the container.
 */
import { describe, expect, test } from "bun:test";
import type { BrowserBounds } from "@/plugins/browser";
import { linuxBrowserAdapter } from "./browser";
import { FakePorts, STATE } from "./browser-fake";

const BOUNDS: BrowserBounds = { x: 10, y: 20, width: 640, height: 400 };
const INSETS = { top: 8, right: 16, bottom: 24, left: 32 };

describe("linuxBrowserAdapter insets and update", () => {
	test("open with insets places the view against the container box", () => {
		const fake = new FakePorts();
		const adapter = linuxBrowserAdapter(fake);
		expect(adapter.open({ label: "docs", url: STATE.url, insets: INSETS })).toEqual({
			ok: true,
			label: "docs",
		});
		expect(fake.calls).toContain("insets:250:400:8,16,24,32");
	});

	test("update with insets re-resolves against the same box", () => {
		const fake = new FakePorts();
		const adapter = linuxBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		expect(adapter.update("docs", { insets: INSETS })).toEqual({ ok: true });
		expect(fake.calls).toContain("insets:250:400:8,16,24,32");
	});

	test("update with bounds re-places the view", () => {
		const fake = new FakePorts();
		const adapter = linuxBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, insets: INSETS });
		expect(adapter.update("docs", { bounds: BOUNDS })).toEqual({ ok: true });
		expect(fake.calls).toContain("place:250:400:10,20,640,400");
	});

	test("visible false hides the view and true restores it", () => {
		const fake = new FakePorts();
		const adapter = linuxBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		expect(adapter.update("docs", { visible: false })).toEqual({ ok: true });
		expect(adapter.update("docs", { visible: true })).toEqual({ ok: true });
		expect(fake.calls).toContain("visible:400:0");
		expect(fake.calls).toContain("visible:400:1");
	});

	test("a hidden surface still answers state and closes", () => {
		const fake = new FakePorts();
		const adapter = linuxBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		adapter.update("docs", { visible: false });
		expect(adapter.state("docs")).toMatchObject({ ok: true, title: "Remote Title" });
		expect(adapter.close("docs")).toEqual({ ok: true, closed: true });
		expect(adapter.state("docs")).toMatchObject({ ok: false, code: "not-found" });
	});

	test("an unknown label is not-found", () => {
		const fake = new FakePorts();
		const adapter = linuxBrowserAdapter(fake);
		expect(adapter.update("gone", { visible: false })).toMatchObject({
			ok: false,
			code: "not-found",
		});
	});
});
