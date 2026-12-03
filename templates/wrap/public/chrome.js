/*
 * The chrome's view: every DOM node the page owns, and nothing else — a click turns into a
 * callback the controller runs.
 *
 * Plain script on purpose: the bridge serves the page with no bundler, so this is loaded with
 * `<script src="/chrome.js">` after `tabs.js` (the model) and before `app.js` (the controller).
 */
(function (global) {
	"use strict";

	function node(id) {
		return document.getElementById(id);
	}

	function element(tag, className, text) {
		const found = document.createElement(tag);
		if (className) found.className = className;
		if (text !== undefined) found.textContent = text;
		return found;
	}

	/** Wire the chrome to one tab model and one set of callbacks; answer the view handle. */
	function mount(model, actions) {
		const chrome = node("chrome");
		const strip = node("tabs");
		const tablist = node("tablist");
		const address = node("address");
		const stateLine = node("state");
		const back = node("back");
		const forward = node("forward");
		const popupBar = node("popup");
		const popupText = node("popup-text");
		/** The URL the banner holds, and the refusal sentence that owns the status line. */
		let pending = "";
		let refusal = "";
		let drawn = "";

		/** The status line's only writer, so "the sentence survives" has one place to hold. */
		function say(text) {
			stateLine.textContent = text;
		}

		/** A tab's accessible name: its title, plus the label that tells two same titles apart. */
		function named(row, at) {
			return row.title + " (tab " + (at + 1) + ")";
		}

		function render() {
			const rows = global.crustTabs.rows(model);
			// Same strip, same nodes: the 1.5s poll must not rebuild what a person is focused on.
			const signature = rows.map((row) => row.label + row.title + row.active).join("|");
			if (signature === drawn) return;
			drawn = signature;
			tablist.textContent = "";
			for (let at = 0; at < rows.length; at++) {
				const row = rows[at];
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
				tablist.append(slot);
			}
		}

		/** Show one refused popup, or hide the banner when the decision is not to. Never forwards. */
		function banner(decision) {
			pending = decision && decision.show ? decision.url : "";
			popupBar.hidden = pending.length === 0;
			popupText.textContent =
				decision && decision.show ? "link leaves this app: " + decision.text : "";
			// The banner is another row of the chrome, so the header just changed height: apply it
			// now rather than when an observer happens to run, shown or hidden by any path.
			actions.relayout();
		}

		/** Paint one state read: address, history flags and the one-line status. */
		function state(answer) {
			address.value = answer.url || "";
			back.disabled = !answer.canGoBack;
			forward.disabled = !answer.canGoForward;
			// A refusal owns the line until forgotten, so a poll cannot replace its sentence with the URL.
			if (refusal.length > 0) return;
			say(answer.loading ? "loading…" : answer.url || "ready");
		}

		/** A refused navigate: named in the address row, with no tab URL changed. */
		function refused(message) {
			refusal = message;
			address.classList.add("refused");
			address.title = message;
			say(message);
		}

		/** Forget a refusal: the marker and its sentence go together, on every path that leaves it. */
		function clean() {
			refusal = "";
			address.classList.remove("refused");
			address.title = "";
		}

		/** No tab is left: the address bar stops claiming the closed page, refusal included. */
		function empty() {
			clean();
			address.value = "";
			back.disabled = true;
			forward.disabled = true;
		}

		/** The header's height in points: the top inset a surface is placed with. */
		function measure() {
			return Math.max(0, Math.ceil(chrome.getBoundingClientRect().height));
		}

		strip.addEventListener("click", (event) => {
			if (!(event.target instanceof Element)) return;
			if (event.target.closest("[data-new]")) {
				actions.newTab();
				return;
			}
			const close = event.target.closest("[data-close]");
			if (close) {
				event.stopPropagation();
				actions.closeTab(close.dataset.close);
				return;
			}
			const tab = event.target.closest(".tab");
			if (tab) actions.selectTab(tab.dataset.label);
		});

		node("reload").addEventListener("click", () => {
			actions.reload();
		});

		node("popup-open").addEventListener("click", async () => {
			if (pending.length === 0) return;
			const answer = await actions.openExternal(pending);
			// The opener refused the scheme: say so instead of pretending it opened.
			if (!answer || answer.ok === false) {
				popupText.textContent = global.crustTabs.messageOf(answer, "the opener refused it");
				return;
			}
			banner(null);
		});

		node("popup-dismiss").addEventListener("click", () => {
			banner(null);
		});

		address.addEventListener("keydown", (event) => {
			if (event.key !== "Enter") return;
			event.preventDefault();
			actions.navigate(address.value);
		});

		address.addEventListener("input", clean);

		document.addEventListener("keydown", (event) => {
			const action = global.crustTabs.actionFor(event);
			if (!action) return;
			event.preventDefault();
			if (action.kind === "new") actions.newTab();
			else if (action.kind === "focus") {
				address.focus();
				address.select();
			} else if (action.kind === "close") {
				const label = model.active();
				if (label) actions.closeTab(label);
			} else {
				const tab = model.list()[action.index];
				if (tab) actions.selectTab(tab.label);
			}
		});

		// A wider window can wrap the strip to a second row, which makes the header taller; the
		// surface must move down with it, and the controller decides whether the height changed.
		if (typeof ResizeObserver === "function") {
			new ResizeObserver(() => {
				actions.layout();
			}).observe(chrome);
		}

		return { say, render, banner, state, refused, clean, empty, measure };
	}

	global.crustChrome = { mount: mount };
})(typeof globalThis !== "undefined" ? globalThis : this);
