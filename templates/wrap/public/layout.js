/*
 * The geometry of the chrome: the header's height, and the insets a surface is placed with.
 *
 * A surface is a native view inside the app's window, so the app owns the rectangle it must leave
 * for the header. Both numbers move together and are remembered here, which is why they are one
 * module rather than threaded through the controller: a banner row appearing is a deliberate
 * re-apply, not a recompute somebody has to remember to trigger.
 *
 * Plain script on purpose: it is loaded with `<script src="/layout.js">` after `tabs.js` and before
 * `app.js`, the same way `chrome.js` is, and it exposes one factory so the controller supplies the
 * view it measures and the tab model it pushes to.
 */
(function (global) {
	"use strict";

	function create(deps) {
		const view = deps.view;
		const tabs = deps.tabs;
		const call = deps.call;
		let headerHeight = 0;

		function insets() {
			return global.crustTabs.insetsFor(headerHeight);
		}

		/**
		 * Read the header's height in the order the page paints it, after the strip shows the tab the
		 * surface belongs to, never from the height of the strip before that row existed. The header a
		 * person sees when the surface appears is the one it must be placed at.
		 */
		function place() {
			headerHeight = view.measure();
			return insets();
		}

		/**
		 * Push the header's height to every live surface. `force` re-applies it even when the number
		 * did not change, which is what the banner needs: a row appearing or leaving is a
		 * deterministic height change, not something to wait for an observer to notice.
		 */
		function layout(force) {
			const height = view.measure();
			if (!force && height === headerHeight) return;
			headerHeight = height;
			for (const tab of tabs.list()) {
				call("browser", "update", { label: tab.label, insets: insets() });
			}
		}

		return { insets: insets, place: place, layout: layout };
	}

	global.crustLayout = { create: create };
})(typeof globalThis !== "undefined" ? globalThis : this);
