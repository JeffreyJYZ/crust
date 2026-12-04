/*
 * The page's two no-DOM decisions, so both can be exercised without a browser.
 *
 * `crustTabs.create()` is the tab model: labels, activation, close. The page owns every DOM
 * node; this file owns nothing but state and the one rule a label carries — it is handed out
 * once and never reused, so a reply from a closed tab can never be mistaken for a live one.
 *
 * `crustTabs.decidePopup(event)` is the listener's decision for a `browser:popup` event. A
 * refused popup is shown to the person and never forwarded on the event alone: remote content
 * can raise that event with any URL, so only a click may call the opener.
 *
 * Plain script on purpose: the chrome page is served from the bridge with no bundler, so this
 * is loaded with `<script src="/tabs.js">` and must not use modules, imports or `document`.
 */
(function (global) {
	"use strict";

	/** The tab model. One instance per page. */
	function create() {
		const tabs = [];
		let active = null;
		let counter = 0;

		function find(label) {
			for (let i = 0; i < tabs.length; i++) {
				if (tabs[i].label === label) return i;
			}
			return -1;
		}

		function get(label) {
			const at = find(label);
			return at < 0 ? undefined : tabs[at];
		}

		function has(label) {
			return find(label) >= 0;
		}

		function list() {
			return tabs.slice();
		}

		function activeLabel() {
			return active;
		}

		/** A new tab at the next label, activated. `counter` only ever grows. */
		function open(options) {
			counter += 1;
			const tab = {
				label: "tab-" + counter,
				url: options && typeof options.url === "string" ? options.url : "",
				title: options && typeof options.title === "string" ? options.title : "New tab",
			};
			tabs.push(tab);
			active = tab.label;
			return tab;
		}

		/** Activate one live label; an unknown label changes nothing. */
		function activate(label) {
			if (!has(label)) return { ok: false, from: active, to: active };
			const from = active;
			active = label;
			return { ok: true, from: from, to: label };
		}

		/**
		 * Remove one tab. Closing the active tab activates its right neighbour, else its left;
		 * closing the last tab leaves no active tab, and the chrome stays usable.
		 */
		function close(label) {
			const at = find(label);
			if (at < 0) return { ok: false, closed: undefined, from: active, active: active };
			const from = active;
			const removed = tabs.splice(at, 1)[0];
			if (active === label) {
				const next = tabs[at] || tabs[at - 1];
				active = next === undefined ? null : next.label;
			}
			return { ok: true, closed: removed, from: from, active: active };
		}

		/** Merge an address or title read from the surface; unknown labels are ignored. */
		function setState(label, patch) {
			const tab = get(label);
			if (tab === undefined) return undefined;
			if (patch && typeof patch.url === "string") tab.url = patch.url;
			if (patch && typeof patch.title === "string" && patch.title.length > 0) {
				tab.title = patch.title;
			}
			return tab;
		}

		return {
			open: open,
			activate: activate,
			close: close,
			get: get,
			list: list,
			has: has,
			active: activeLabel,
			setState: setState,
		};
	}

	/** The four margins every surface carries: the chrome's measured height at the top only. */
	function insetsFor(height) {
		return { top: height, right: 0, bottom: 0, left: 0 };
	}

	/** A refusal's own words, so the page never invents a reason for one. */
	function messageOf(answer, fallback) {
		if (answer && typeof answer.message === "string" && answer.message.length > 0) {
			return answer.message;
		}
		return fallback;
	}

	/** What the tab strip draws, so the page's render is a loop over finished rows. */
	function rows(model) {
		const active = model.active();
		return model.list().map(function (tab) {
			return {
				label: tab.label,
				title: tab.title || "New tab",
				active: tab.label === active,
			};
		});
	}

	/** The keyboard shortcuts, as intent. `null` means this key is not one of ours. */
	function actionFor(event) {
		if (!event || !(event.metaKey || event.ctrlKey)) return null;
		const key = String(event.key || "").toLowerCase();
		if (key === "t") return { kind: "new" };
		if (key === "w") return { kind: "close" };
		if (key === "l") return { kind: "focus" };
		if (key >= "1" && key <= "9") return { kind: "select", index: Number(key) - 1 };
		return null;
	}

	/** The most of a url the banner shows, so one long path cannot own the strip. */
	const SHOWN = 140;

	/**
	 * What to show for one `browser:popup` event.
	 *
	 * `{ show: false }` when the platform already handed it to the system opener, or when the
	 * event carried no usable URL. Otherwise `{ show: true, url, host, text }` — the URL exactly
	 * as the event carried it, and a host to name it by. Nothing here calls an opener.
	 */
	function decidePopup(event) {
		if (!event || event.handedToOpener === true) return { show: false };
		const url = typeof event.url === "string" ? event.url : "";
		if (url.length === 0) return { show: false };
		let parsed;
		try {
			parsed = new URL(url);
		} catch (error) {
			return { show: false };
		}
		const scheme = parsed.protocol || "";
		const host = parsed.host || scheme;
		const path = (parsed.pathname || "") + (parsed.search || "");
		const text = (host + path).slice(0, SHOWN);
		return { show: true, url: url, host: host, text: text };
	}

	global.crustTabs = {
		create: create,
		decidePopup: decidePopup,
		insetsFor: insetsFor,
		messageOf: messageOf,
		rows: rows,
		actionFor: actionFor,
	};
})(typeof globalThis !== "undefined" ? globalThis : this);
