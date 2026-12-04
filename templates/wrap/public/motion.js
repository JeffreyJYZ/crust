/*
 * The chrome's motion helpers: one place that restarts a CSS animation, so a class can be
 * re-applied on every event without the browser coalescing two identical class lists.
 *
 * Plain script on purpose: the bridge serves the page with no bundler, so this is loaded with
 * `<script src="/motion.js">` before `chrome.js`, which calls it on a pointerdown and a switch.
 */
(function (global) {
	"use strict";

	/** Remove a class, force a reflow, add it back: the animation runs again. */
	function restart(node, className) {
		if (!node) return;
		node.classList.remove(className);
		void node.offsetWidth;
		node.classList.add(className);
	}

	/** Flash the toolbar's dot so a person sees the chrome itself take the click. */
	function pulse() {
		restart(document.getElementById("pulse"), "pulse");
	}

	/** Run one motion class on a node, by name. */
	function mark(node, className) {
		restart(node, className);
	}

	global.crustMotion = { restart, pulse, mark };
})(typeof globalThis !== "undefined" ? globalThis : this);