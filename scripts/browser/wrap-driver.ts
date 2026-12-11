/**
 * The page's driver: it presses the shortcuts a person has, never a class, so a restyle does not
 * break the proof and a lost shortcut does. It waits for the surface to open, reads the bar, steps
 * history, raises a refused popup, opens it, raises one the plugin already opened, reloads and
 * closes, snapshots the chrome at each step, and posts one report back through the app's backend.
 */

import { DOM_HELPERS } from "./wrap-driver-helpers.ts";
import { WRAPPED_URL } from "./wrap-template.ts";

/** The refused popup the driver raises; its host is what the notice row must name. */
export const POPUP_URL = "https://news.test/story/1?x=1";

/** A `<script>` body, run after the template's scripts so the page's boot has happened. */
export function driver(reportUrl: string): string {
	const head = `<script>(async function () {
	var REPORT = ${JSON.stringify(reportUrl)};
	var WRAPPED = ${JSON.stringify(WRAPPED_URL)};
	var POPUP = ${JSON.stringify(POPUP_URL)};
`;
	const tail = `		out.error = String((error && error.message) || error);
	}
	await fetch(REPORT, { method: "POST", body: JSON.stringify(out) });
})();</script>`;
	return head + DOM_HELPERS + "\n" + SEQUENCE + tail;
}

/** The steps, in the order a person takes them. `out.marks` records each call index it starts at. */
const SEQUENCE = `	var out = { records: window.crust.records, phases: {}, marks: {}, openerBeforeClick: -1, error: null };
	try {
		await until(function () { return calls("browser", "open").length === 1; });
		await wait(150);
		out.phases.boot = snap();
		key("[");
		await until(function () { return calls("browser", "back").length === 1; });
		await wait(80);
		out.phases.back = snap();
		key("]");
		await until(function () { return calls("browser", "forward").length === 1; });
		await wait(80);
		out.phases.forward = snap();
		out.marks.popup = window.crust.records.length;
		window.crust.emit("browser:popup", { handedToOpener: false, url: POPUP });
		await until(function () { return !snap().noticeHidden; });
		out.phases.popup = snap();
		await until(function () { return insetSince(out.marks.popup, out.phases.popup.header); });
		out.openerBeforeClick = calls("opener", "openUrl").length;
		var openButton = byName("button", "Open");
		if (!openButton) throw new Error("no notice Open button");
		out.marks.opened = window.crust.records.length;
		openButton.click();
		await until(function () { return snap().noticeHidden; });
		out.phases.opened = snap();
		await until(function () { return insetSince(out.marks.opened, out.phases.opened.header); });
		window.crust.emit("browser:popup", { handedToOpener: true, url: POPUP });
		await wait(200);
		out.phases.handed = snap();
		out.marks.reload = window.crust.records.length;
		key("r");
		await until(function () {
			return window.crust.records.slice(out.marks.reload).some(function (r) {
				return r.plugin === "browser" && r.command === "navigate";
			});
		});
		out.phases.reloaded = snap();
		key("w");
		await until(function () { return calls("window", "close").length === 1; });
		out.phases.closed = snap();
	} catch (error) {`;
