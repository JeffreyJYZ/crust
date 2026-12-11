// The notice row: the one line the chrome shows for a refused link or a refused popup.
//
// It lives in its own file because it is the chrome's only transient surface: it owns when the
// row appears, which URL an Open control would hand to the system opener, and when it leaves.
// Growing the header means the surface's top inset must move with it, so every show and hide
// re-applies geometry through the callback the controller passes in.
//
// Plain script on purpose: it is loaded with `<script src="/notice.js">` before `/app.js`, and
// it publishes one factory, the same way the old chrome's modules did.

(function (global) {
	"use strict";

	/** The most of a URL the row shows, so one long path cannot own the line. */
	const SHOWN = 140;
	/** A notice nobody dismisses leaves on its own after this long. */
	const NOTICE_MS = 6000;

	/**
	 * What to show for one `browser:popup` event.
	 *
	 * `{ show: false }` when the platform already handed it to the system opener, or when the
	 * event carried no usable URL. Otherwise `{ show: true, url, text }`, the URL exactly as the
	 * event carried it. Nothing here calls an opener.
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
		const host = parsed.host || parsed.protocol || "";
		const path = (parsed.pathname || "") + (parsed.search || "");
		return { show: true, url: url, text: (host + path).slice(0, SHOWN) };
	}

	/** Mount the row on the nodes the page already has; answer its one handle. */
	function create(deps) {
		const call = deps.call;
		const ok = deps.ok;
		const messageOf = deps.messageOf;
		const relayout = deps.relayout;
		const row = document.getElementById("notice");
		const text = document.getElementById("notice-text");
		const open = document.getElementById("notice-open");
		const dismiss = document.getElementById("notice-dismiss");
		/** The popup URL the row would open, empty when the row is not about one. */
		let pending = "";
		let timer = 0;

		/** Show one line, with the Open control only when there is something to open. */
		async function say(message, url) {
			pending = typeof url === "string" ? url : "";
			text.textContent = message;
			open.hidden = pending.length === 0;
			row.hidden = false;
			await relayout();
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => {
				hide();
			}, NOTICE_MS);
		}

		/** The row's only hider, so the line and the pending URL always leave together. */
		async function hide() {
			if (timer) clearTimeout(timer);
			timer = 0;
			pending = "";
			row.hidden = true;
			await relayout();
		}

		/** Show one refused popup, or hide the row when the decision is not to. Never forwards. */
		async function banner(decision) {
			if (!decision || decision.show !== true) {
				await hide();
				return;
			}
			await say("link leaves this app: " + decision.text, decision.url);
		}

		open.addEventListener("click", async () => {
			if (pending.length === 0) return;
			const answer = await call("opener", "openUrl", { url: pending });
			// The opener refused the scheme: say so instead of pretending it opened.
			if (!ok(answer)) {
				text.textContent = messageOf(answer, "the opener refused it");
				return;
			}
			await hide();
		});

		dismiss.addEventListener("click", () => {
			hide();
		});

		return { say, hide, banner };
	}

	global.crustNotice = { create, decidePopup };
})(typeof globalThis !== "undefined" ? globalThis : this);
