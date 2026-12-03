/**
 * The page's driver: it clicks by role and accessible name, never by a class, so a restyle does
 * not break the proof and a broken label does. It acts the way a person would — open a tab,
 * switch, close, type an address, press the popup banner — snapshots what the chrome showed at
 * each step, and posts one report back through the app's own backend.
 *
 * New tabs use Cmd+T because the template ships no visible control for one; the absence is
 * recorded (`newTabButtons`) rather than assumed away.
 */

import { WRAPPED_URL } from "./wrap-template.ts";

/** The refused popup the driver raises; its host is what the banner must name. */
export const POPUP_URL = "https://news.test/story/1?x=1";

/** A `<script>` body, run after the template's three scripts so the page's boot has happened. */
export function driver(reportUrl: string): string {
	return `<script>(async function () {
	var REPORT = ${JSON.stringify(reportUrl)};
	var WRAPPED = ${JSON.stringify(WRAPPED_URL)};
	var POPUP = ${JSON.stringify(POPUP_URL)};
	var wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
	var roleOf = function (el) {
		var marked = el.getAttribute("role");
		if (marked) return marked;
		if (el.tagName === "BUTTON") return "button";
		if (el.tagName === "INPUT") return "textbox";
		return "";
	};
	var nameOf = function (el) {
		var text = el.getAttribute("aria-label") || el.textContent || "";
		return text.replace(/\\s+/g, " ").trim();
	};
	var all = function (role) {
		return Array.from(document.querySelectorAll("*")).filter(function (el) {
			return roleOf(el) === role;
		});
	};
	var byName = function (role, name) {
		var found = all(role).filter(function (el) { return nameOf(el) === name; });
		return found[0] || null;
	};
	var tabs = function () { return all("tab"); };
	var activeTab = function () {
		var found = tabs().filter(function (el) {
			return el.getAttribute("aria-selected") === "true";
		});
		return found[0] || null;
	};
	var closeOf = function (tab) {
		var found = Array.from(tab.querySelectorAll("*")).filter(function (el) {
			return roleOf(el) === "button" && /^Close /.test(nameOf(el));
		});
		return found[0] || null;
	};
	var until = async function (ok) {
		for (var i = 0; i < 80; i++) { if (ok()) return true; await wait(50); }
		return false;
	};
	var chrome = function () {
		var el = document.getElementById("chrome");
		return el ? Math.ceil(el.getBoundingClientRect().height) : 0;
	};
	var textOf = function (id) {
		var el = document.getElementById(id);
		return el ? el.textContent || "" : "";
	};
	var snap = function () {
		var address = document.getElementById("address");
		var popup = document.getElementById("popup");
		return {
			tabs: tabs().map(function (el) {
				return { name: nameOf(el), active: el.getAttribute("aria-selected") === "true" };
			}),
			state: textOf("state"),
			address: address ? address.value : "",
			addressTitle: address ? address.title : "",
			header: chrome(),
			popupHidden: popup ? popup.hidden : true,
			popupText: textOf("popup-text")
		};
	};
	var key = function (k) {
		document.dispatchEvent(new KeyboardEvent("keydown", { key: k, metaKey: true, bubbles: true }));
	};
	var out = {
		records: window.crust.records, phases: {}, newTabButtons: 0,
		openerBeforeClick: -1, error: null
	};
	try {
		await until(function () { return tabs().length === 1; });
		await wait(150);
		out.phases.boot = snap();
		out.newTabButtons = all("button").filter(function (el) {
			return /new tab/i.test(nameOf(el));
		}).length;
		key("t");
		await until(function () { return tabs().length === 2; });
		await wait(80);
		out.phases.second = snap();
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
		var close = active ? closeOf(active) : null;
		if (!close) throw new Error("no close button on the active tab");
		close.click();
		await until(function () { return tabs().length === 1; });
		await wait(80);
		out.phases.closed = snap();
		var address = byName("textbox", "Address");
		if (!address) throw new Error("no Address field");
		address.value = "https://other.test/story";
		address.dispatchEvent(new Event("input", { bubbles: true }));
		address.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		await until(function () {
			return (document.getElementById("address") || {}).title !== "";
		});
		out.phases.refused = snap();
		await until(function () {
			return (document.getElementById("address") || {}).value === WRAPPED;
		});
		out.phases.refusedAfterPoll = snap();
		window.crust.emit("browser:popup", { handedToOpener: false, url: POPUP });
		await wait(20);
		out.phases.popup = snap();
		out.openerBeforeClick = out.records.filter(function (r) {
			return r.plugin === "opener";
		}).length;
		var openButton = byName("button", "Open");
		if (!openButton) throw new Error("no banner Open button");
		openButton.click();
		await until(function () {
			var popup = document.getElementById("popup");
			return popup ? popup.hidden : false;
		});
		out.phases.opened = snap();
		var last = activeTab();
		var lastClose = last ? closeOf(last) : null;
		if (!lastClose) throw new Error("no close button on the last tab");
		lastClose.click();
		await until(function () { return tabs().length === 0; });
		out.phases.empty = snap();
		key("t");
		await until(function () { return tabs().length === 1; });
		await wait(80);
		out.phases.reopened = snap();
	} catch (error) {
		out.error = String((error && error.message) || error);
	}
	await fetch(REPORT, { method: "POST", body: JSON.stringify(out) });
})();</script>`;
}
