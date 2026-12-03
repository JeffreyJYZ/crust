/*
 * The chrome's view: every DOM node the page owns, and nothing else. No surface command lives
 * here — a click turns into a callback the controller runs, so this file never decides what a
 * tab means.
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
		const address = node("address");
		const stateLine = node("state");
		const back = node("back");
		const forward = node("forward");
		const popupBar = node("popup");
		const popupText = node("popup-text");
		/** The URL a person has not yet decided to open; the banner is its only holder. */
		let pending = "";

		function say(text) {
			stateLine.textContent = text;
		}

		function render() {
			strip.textContent = "";
			for (const row of global.crustTabs.rows(model)) {
				const button = element("button", row.active ? "tab active" : "tab");
				button.type = "button";
				button.dataset.label = row.label;
				button.setAttribute("role", "tab");
				button.setAttribute("aria-selected", row.active ? "true" : "false");
				const close = element("span", "close", "×");
				close.dataset.close = row.label;
				close.setAttribute("role", "button");
				close.setAttribute("aria-label", "Close " + row.title);
				button.append(element("span", "name", row.title), close);
				strip.append(button);
			}
		}

		/** Show one refused popup, or hide the banner when the decision is not to. Never forwards. */
		function banner(decision) {
			pending = decision && decision.show ? decision.url : "";
			popupBar.hidden = pending.length === 0;
			popupText.textContent =
				decision && decision.show ? "link leaves this app: " + decision.text : "";
		}

		/** Paint one state read: address, history flags and the one-line status. */
		function state(answer) {
			address.value = answer.url || "";
			back.disabled = !answer.canGoBack;
			forward.disabled = !answer.canGoForward;
			say(answer.loading ? "loading…" : answer.url || "ready");
		}

		/** A refused navigate: named in the address row, with no tab URL changed. */
		function refused(message) {
			address.classList.add("refused");
			address.title = message;
			say(message);
		}

		function clean() {
			address.classList.remove("refused");
			address.title = "";
		}

		/** No tab is left: the address bar stays usable and stops claiming the closed page. */
		function empty() {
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

		// A wider window can wrap the strip to a second row, which makes the header taller. The
		// surface must move down with it; the controller decides whether the height changed.
		if (typeof ResizeObserver === "function") {
			new ResizeObserver(() => {
				actions.layout();
			}).observe(chrome);
		}

		return {
			say: say,
			render: render,
			banner: banner,
			state: state,
			refused: refused,
			clean: clean,
			empty: empty,
			measure: measure,
		};
	}

	global.crustChrome = { mount: mount };
})(typeof globalThis !== "undefined" ? globalThis : this);
