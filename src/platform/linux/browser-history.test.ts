/**
 * The Linux adapter's history commands, with the view's own calls faked. WebKitGTK answers
 * `webkit_web_view_go_back` and reports whether it moved through the same `can_go_back` the state
 * read uses, so "no history" arrives as a value rather than a thrown call.
 */
import { describe, expect, test } from "bun:test";
import type { BrowserBounds } from "@/plugins/browser";
import { linuxBrowserAdapter } from "./browser";
import { FakePorts, STATE } from "./browser-fake";

const BOUNDS: BrowserBounds = { x: 10, y: 20, width: 640, height: 400 };

/** The same fake, answering that there is nowhere to step. */
class NoHistory extends FakePorts {
	goBack(): boolean {
		return false;
	}
	goForward(): boolean {
		return false;
	}
}

describe("linuxBrowserAdapter history", () => {
	test("back and forward step the view and report whether it moved", () => {
		const fake = new FakePorts();
		const adapter = linuxBrowserAdapter(fake);
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		expect(adapter.back("docs")).toEqual({ ok: true, moved: true });
		expect(adapter.forward("docs")).toEqual({ ok: true, moved: true });
		expect(fake.calls).toContain("go_back:400");
		expect(fake.calls).toContain("go_forward:400");
	});

	test("an empty history is a value, not a refusal", () => {
		const adapter = linuxBrowserAdapter(new NoHistory());
		adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		expect(adapter.back("docs")).toEqual({ ok: true, moved: false });
		expect(adapter.forward("docs")).toEqual({ ok: true, moved: false });
	});

	test("a surface that is not open is not-found, before any view call", () => {
		const adapter = linuxBrowserAdapter(new FakePorts());
		expect(adapter.back("gone")).toMatchObject({ ok: false, code: "not-found" });
		expect(adapter.forward("gone")).toMatchObject({ ok: false, code: "not-found" });
	});
});
