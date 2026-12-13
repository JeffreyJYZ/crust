(function (global) {
	"use strict";

	const SHOWN = 140;
	const NOTICE_MS = 6000;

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
		return {
			show: true,
			url: url,
			text: (host + path).slice(0, SHOWN),
		};
	}

	function create(deps) {
		const call = deps.call;
		const ok = deps.ok;
		const messageOf = deps.messageOf;
		const relayout = deps.relayout;
		const row = document.getElementById("notice");
		const text = document.getElementById("notice-text");
		const open = document.getElementById("notice-open");
		const dismiss = document.getElementById("notice-dismiss");
		let pending = "";
		let timer = 0;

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

		async function hide() {
			if (timer) clearTimeout(timer);
			timer = 0;
			pending = "";
			row.hidden = true;
			await relayout();
		}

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

		return {
			say,
			hide,
			banner,
		};
	}

	global.crustNotice = { create, decidePopup };
})(typeof globalThis !== "undefined" ? globalThis : this);
