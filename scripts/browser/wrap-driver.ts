/**
 * The page's driver: it clicks by role and accessible name, never by a class, so a restyle does
 * not break the proof and a broken label does. It acts the way a person would — press the strip's
 * New tab control, switch, close, type an address, press the popup banner — snapshots what the
 * chrome showed at each step, and posts one report back through the app's own backend.
 *
 * Every path a refusal can be forgotten by is walked: an edit, a successful navigation, a tab
 * switch and a close. The keyboard shortcut is exercised once, after the control proved itself.
 */

import { DOM_HELPERS } from "./wrap-driver-helpers.ts";
import { WRAPPED_URL } from "./wrap-template.ts";

/** The refused popup the driver raises; its host is what the banner must name. */
export const POPUP_URL = "https://news.test/story/1?x=1";

/** A `<script>` body, run after the template's three scripts so the page's boot has happened. */
export function driver(reportUrl: string): string {
	const head = `<script>(async function () {
	var REPORT = ${JSON.stringify(reportUrl)};
	var WRAPPED = ${JSON.stringify(WRAPPED_URL)};
	var POPUP = ${JSON.stringify(POPUP_URL)};
	var FOREIGN = "https://other.test/story";
`;
	const tail = `	out.error = String((error && error.message) || error);
	}
	await fetch(REPORT, { method: "POST", body: JSON.stringify(out) });
})();</script>`;
	return head + DOM_HELPERS + "\n" + SEQUENCE + tail;
}

/** The steps, in the order a person takes them. `out.marks` records each call index it starts at. */
const SEQUENCE = `	var out = {
		records: window.crust.records, phases: {}, marks: {}, structure: [],
		newTabButtons: 0, newTabName: "", newTabFocusable: false,
		openerBeforeClick: -1, error: null
	};
	try {
		await until(function () { return tabs().length === 1; });
		await wait(150);
		out.phases.boot = snap();
		var add = byName("button", "New tab");
		out.newTabName = add ? nameOf(add) : "";
		out.newTabButtons = all("button").filter(function (el) {
			return /new tab/i.test(nameOf(el));
		}).length;
		out.newTabFocusable = !!add && add.tagName === "BUTTON" && add.tabIndex >= 0 &&
			!add.disabled;
		if (!add) throw new Error("no New tab control");
		add.click();
		await until(function () { return tabs().length === 2; });
		await wait(80);
		out.phases.second = snap();
		// Sampled with two tabs on screen, so "each with its own name" is a fact about a pair.
		out.structure = structure();
		var back = tabs().filter(function (el) {
			return el.getAttribute("aria-selected") !== "true";
		})[0];
		if (!back) throw new Error("no inactive tab to switch back to");
		var backName = nameOf(back);
		back.click();
		await until(function () {
			return tabs().some(function (el) {
				return nameOf(el) === backName && el.getAttribute("aria-selected") === "true";
			});
		});
		await wait(80);
		out.phases.switched = snap();
		var active = activeTab();
		if (!active) throw new Error("no active tab");
		closeOf(active).click();
		await until(function () { return tabs().length === 1; });
		await wait(80);
		out.phases.closed = snap();
		address(FOREIGN);
		await until(function () { return textOf("state").indexOf("other.test") >= 0; });
		out.phases.refused = snap();
		await until(function () {
			return (document.getElementById("address") || {}).value === WRAPPED;
		});
		out.phases.refusedAfterPoll = snap();
		var field = document.getElementById("address");
		field.focus();
		field.value = "typed-text";
		field.dispatchEvent(new Event("input", { bubbles: true }));
		await poll();
		out.phases.addressTyped = snap();
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		await poll();
		out.phases.addressCommitted = snap();
		address(WRAPPED);
		await until(function () {
			var field = document.getElementById("address") || {};
			return field.title === "" && textOf("state") === WRAPPED;
		});
		out.phases.navigated = snap();
		address(FOREIGN);
		await until(function () { return textOf("state").indexOf("other.test") >= 0; });
		out.phases.refusedAgain = snap();
		out.marks.popup = window.crust.records.length;
		window.crust.emit("browser:popup", { handedToOpener: false, url: POPUP });
		await until(function () { return hidden("popup", false); });
		out.phases.popup = snap();
		await until(function () { return insetSince(out.marks.popup, out.phases.popup.header); });
		out.openerBeforeClick = out.records.filter(function (r) {
			return r.plugin === "opener";
		}).length;
		var openButton = byName("button", "Open");
		if (!openButton) throw new Error("no banner Open button");
		out.marks.opened = window.crust.records.length;
		openButton.click();
		await until(function () { return hidden("popup", true); });
		out.phases.opened = snap();
		await until(function () { return insetSince(out.marks.opened, out.phases.opened.header); });
		var last = activeTab();
		if (!last) throw new Error("no tab left to close");
		closeOf(last).click();
		await until(function () { return tabs().length === 0; });
		out.phases.empty = snap();
		key("t");
		await until(function () { return tabs().length === 1; });
		await wait(80);
		out.phases.reopened = snap();
	} catch (error) {`;
