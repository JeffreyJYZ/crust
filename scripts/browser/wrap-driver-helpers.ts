/**
 * The page-side helpers the driver's script uses: finding a control by role and accessible name,
 * waiting for the chrome to settle, and reading back what it shows. Kept in its own module because
 * they are one block of the generated `<script>` body, and the sequence that uses them is another.
 */

/** Every helper the driver's sequence calls, as the script body's declarations. */
export const DOM_HELPERS = `	var wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
	// The chrome re-reads state every 1.5 s. Waiting past one interval is what proves the interval
	// itself respects an edit, rather than a read the proof asked for.
	var poll = function () { return wait(1900); };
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
	// The close control names itself off its tab's own name, so the two are addressable apart.
	var closeOf = function (tab) { return byName("button", "Close " + nameOf(tab)); };
	// A MessageChannel turn is not throttled the way a background window's timers are, so the
	// poll advances even when the window is visible but not on the active Space.
	var tick = function () {
		return new Promise(function (done) {
			var channel = new MessageChannel();
			channel.port1.onmessage = function () { done(); };
			channel.port2.postMessage(0);
		});
	};
	var until = async function (ok) {
		var end = performance.now() + 4000;
		while (performance.now() < end) {
			if (ok()) return true;
			await tick();
		}
		return ok();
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
		var field = document.getElementById("address");
		var popup = document.getElementById("popup");
		return {
			tabs: tabs().map(function (el) {
				return { name: nameOf(el), active: el.getAttribute("aria-selected") === "true" };
			}),
			state: textOf("state"),
			address: field ? field.value : "",
			addressTitle: field ? field.title : "",
			refused: field ? field.classList.contains("refused") : false,
			header: chrome(),
			popupHidden: popup ? popup.hidden : true,
			popupText: textOf("popup-text")
		};
	};
	var structure = function () {
		return tabs().map(function (tab) {
			var close = closeOf(tab);
			return {
				name: nameOf(tab),
				tabTag: tab.tagName,
				tabFocusable: tab.tabIndex >= 0 && !tab.disabled,
				nested: Array.from(tab.querySelectorAll("*")).some(function (el) {
					return roleOf(el) === "button";
				}),
				closeName: close ? nameOf(close) : "",
				closeTag: close ? close.tagName : "",
				closeFocusable: !!close && close.tabIndex >= 0 && !close.disabled,
				closeSibling: !!close && close !== tab && close.parentElement === tab.parentElement
			};
		});
	};
	var key = function (k) {
		document.dispatchEvent(new KeyboardEvent("keydown", { key: k, metaKey: true, bubbles: true }));
	};
	var address = function (value) {
		var field = byName("textbox", "Address");
		if (!field) throw new Error("no Address field");
		field.value = value;
		field.dispatchEvent(new Event("input", { bubbles: true }));
		field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	};
	var hidden = function (id, want) {
		var el = document.getElementById(id);
		return el ? el.hidden === want : false;
	};
	var insetSince = function (from, top) {
		return window.crust.records.slice(from).some(function (r) {
			return r.command === "update" && r.args.insets && r.args.insets.top === top;
		});
	};`;
