/**
 * The stub bridge the page under test gets instead of crust's: this proves the page's own
 * decisions, so `invoke` answers locally and every call is kept for the runner. A title and url
 * per label it has seen, a refusal for a foreign origin, and `listen` handlers the driver can
 * raise `browser:popup` on itself. Installed before the template's scripts.
 */

import { APP_NAME, WRAPPED_ORIGIN } from "./wrap-template.ts";

/** A `<script>` body, inserted after `<body>` so the page's own scripts run with it in place. */
export const STUB = `<script>(function () {
	var realCrust = window.crust;
	var ORIGIN = ${JSON.stringify(WRAPPED_ORIGIN)};
	var APP_NAME = ${JSON.stringify(APP_NAME)};
	var states = new Map();
	var handlers = {};
	var records = [];
	function titleFor(url) {
		try { return new URL(url).hostname || String(url); } catch (error) { return String(url); }
	}
	function chromeHeight() {
		// The header the surface is placed in: the bar, plus the notice row while it shows.
		var bar = document.getElementById("bar");
		var notice = document.getElementById("notice");
		var top = bar ? Math.ceil(bar.getBoundingClientRect().height) : 0;
		var extra =
			notice && !notice.hidden ? Math.ceil(notice.getBoundingClientRect().height) : 0;
		return top + extra;
	}
	function answer(plugin, command, args) {
		var label = args && args.label;
		if (plugin === "app" && command === "info") {
			return { id: "land.jyz.wrap-demo", name: APP_NAME, version: "0.1.0", packaged: false };
		}
		if (plugin === "browser" && command === "open") {
			states.set(label, { url: args.url || "", title: titleFor(args.url) });
			return { ok: true, label: label };
		}
		if (plugin === "browser" && command === "close") {
			states.delete(label);
			return { ok: true, closed: true };
		}
		if (plugin === "browser" && command === "update") return { ok: true, label: label };
		if (plugin === "browser" && command === "state") {
			var found = states.get(label);
			if (!found) return { ok: false, code: "not-found", message: "no surface " + label };
			if (found.canGoBack === undefined) found.canGoBack = false;
			if (found.canGoForward === undefined) found.canGoForward = false;
			return {
				ok: true, url: found.url, title: found.title,
				loading: false, canGoBack: found.canGoBack, canGoForward: found.canGoForward
			};
		}
		if (plugin === "browser" && command === "navigate") {
			var origin = "";
			try { origin = new URL(args.url).origin; } catch (error) { origin = ""; }
			if (origin !== ORIGIN) {
				return {
					ok: false, code: "bad-request",
					message: "crust: origin not in browser.origins — " + (origin || args.url)
				};
			}
			var tab = states.get(label);
			if (tab) { tab.url = args.url; tab.title = titleFor(args.url); tab.canGoBack = true; }
			return { ok: true };
		}
		if (plugin === "browser" && command === "back") {
			var t = states.get(label);
			if (t) t.canGoBack = false;
			return { ok: true, moved: true };
		}
		if (plugin === "browser" && command === "forward") {
			return { ok: true, moved: true };
		}
		return { ok: true };
	}
	window.crust = {
		ready: Promise.resolve(),
		invoke: function (plugin, command, args) {
			var call = { plugin: plugin, command: command, args: args || {} };
			// The header's height at the instant of the call: an insets value that disagrees with
			// it was measured from a layout a person never saw.
			call.header = chromeHeight();
			call.answer = answer(plugin, command, args || {});
			records.push(call);
			return Promise.resolve(call.answer);
		},
		listen: function (name, fn) {
			(handlers[name] || (handlers[name] = [])).push(fn);
			return function () {};
		},
		emit: function (name, event) {
			var list = handlers[name] || [];
			for (var i = 0; i < list.length; i++) list[i](event);
		},
		records: records
	};
	// The capture run keeps the real bridge so window.capture is reachable through the stub.
	window.__realCrust = realCrust;
})();</script>`;
