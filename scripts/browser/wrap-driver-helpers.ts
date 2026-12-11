/**
 * The page-side helpers the driver's script uses: finding a control by role and accessible name,
 * waiting for the chrome to settle, and reading back what the bar and the notice row show. Kept in
 * its own module because they are one block of the generated `<script>` body, and the sequence that
 * uses them is another.
 */

/** Every helper the driver's sequence calls, as the script body's declarations. */
export const DOM_HELPERS = `	var wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
	// The chrome re-reads state every 1.5 s. Waiting past one interval is what proves the interval
	// itself runs, rather than a read the proof asked for.
	var poll = function () { return wait(1900); };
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
	var shown = function (el) {
		if (!el) return false;
		var box = el.getBoundingClientRect();
		return !el.hidden && box.width > 0 && box.height > 0;
	};
	var roleOf = function (el) {
		var marked = el.getAttribute("role");
		if (marked) return marked;
		if (el.tagName === "BUTTON") return "button";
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
	var row = function (id) { return document.getElementById(id); };
	var heightOf = function (id) {
		var el = row(id);
		if (!el || !shown(el)) return 0;
		return Math.ceil(el.getBoundingClientRect().height);
	};
	// The header is the bar plus the notice row: exactly the top inset a surface is placed with.
	var header = function () { return heightOf("bar") + heightOf("notice"); };
	// Every visible button outside the notice row: the removed toolbar and strip must leave none.
	var controls = function () {
		return all("button").filter(function (el) {
			if (!shown(el)) return false;
			var notice = row("notice");
			return !notice || !notice.contains(el);
		}).length;
	};
	var snap = function () {
		var open = row("notice-open");
		return {
			title: (row("title") || {}).textContent || "",
			bar: heightOf("bar"),
			header: header(),
			noticeHidden: !shown(row("notice")),
			noticeText: (row("notice-text") || {}).textContent || "",
			openHidden: !shown(open),
			tabs: all("tab").length,
			controls: controls()
		};
	};
	var key = function (k) {
		document.dispatchEvent(new KeyboardEvent("keydown", { key: k, metaKey: true, bubbles: true }));
	};
	var calls = function (plugin, command) {
		return window.crust.records.filter(function (r) {
			return r.plugin === plugin && r.command === command;
		});
	};
	var insetSince = function (from, top) {
		return window.crust.records.slice(from).some(function (r) {
			return r.command === "update" && r.args.insets && r.args.insets.top === top;
		});
	};`;
