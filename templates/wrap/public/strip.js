/*
 * The tab strip's DOM: one slot per row, the tab and its close control as siblings, and the
 * state diff that decides which slots are new, closing, lifting or settling.
 *
 * Plain script on purpose: the bridge serves the page with no bundler, so this is loaded with
 * `<script src="/strip.js">` after `tabs.js` (the model) and before `chrome.js` (the view).
 * It owns no model state — it is handed the rows and the active label on every render.
 */
(function (global) {
	"use strict";

	function element(tag, className, text) {
		const found = document.createElement(tag);
		if (className) found.className = className;
		if (text !== undefined) found.textContent = text;
		return found;
	}

	/** A tab's accessible name: its title, plus the label that tells two same titles apart. */
	function named(row, at) {
		return row.title + " (tab " + (at + 1) + ")";
	}

	/** One slot: the tab button and its close button, siblings in a presentation role. */
	function build(row, at) {
		const name = named(row, at);
		const slot = element("div", "tab-slot");
		slot.setAttribute("role", "presentation");
		const tab = element("button", row.active ? "tab active" : "tab");
		tab.type = "button";
		tab.dataset.label = row.label;
		tab.setAttribute("role", "tab");
		tab.setAttribute("aria-selected", row.active ? "true" : "false");
		tab.setAttribute("aria-label", name);
		tab.append(element("span", "name", row.title));
		// The close is the tab's SIBLING, never its child: a button inside a button is invalid, takes no focus and folds its name in.
		const close = element("button", "close", "×");
		close.type = "button";
		close.dataset.close = row.label;
		close.setAttribute("aria-label", "Close " + name);
		slot.append(tab, close);
		return slot;
	}

	/**
	 * Paint the strip in place. The signature is the same one the view used, so the 1.5s poll
	 * does not rebuild what a person is focused on; a changed signature diffs the old slots for
	 * the motion classes, then appends the new ones.
	 */
	function create() {
		let drawn = "";
		let painted = [];
		let activeDrawn = null;

		function render(tablist, model) {
			const rows = global.crustTabs.rows(model);
			const signature = rows.map((row) => row.label + row.title + row.active).join("|");
			if (signature === drawn) return;
			drawn = signature;

			const live = new Set(rows.map((row) => row.label));
			const before = new Set(painted.map((row) => row.label));
			const closing = [];
			for (const old of painted) {
				if (live.has(old.label)) continue;
				old.slot.classList.add("closing");
				closing.push(old.slot);
			}

			// Same strip, same nodes: only the rows that changed are rebuilt.
			tablist.textContent = "";
			for (const slot of closing) tablist.append(slot);
			painted = [];
			for (let at = 0; at < rows.length; at++) {
				const slot = build(rows[at], at);
				if (!before.has(rows[at].label)) slot.classList.add("entering");
				tablist.append(slot);
				painted.push({ label: rows[at].label, slot });
			}

			if (closing.length > 0) {
				setTimeout(() => {
					for (const slot of closing) slot.remove();
				}, 240);
			}

			const active = model.active();
			if (activeDrawn !== null && activeDrawn !== active) {
				for (const row of painted) {
					const tab = row.slot.querySelector(".tab");
					if (!tab) continue;
					if (row.label === active) tab.classList.add("switching");
					else if (row.label === activeDrawn) tab.classList.add("settling");
				}
			}
			activeDrawn = active;
		}

		return { render };
	}

	global.crustStrip = { create, build, named };
})(typeof globalThis !== "undefined" ? globalThis : this);