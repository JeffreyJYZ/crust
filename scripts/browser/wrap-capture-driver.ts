/**
 * The capture run's page script: wait for the chrome to settle, then take the app's own
 * `window.capture` of the `main` window and hand the PNG to the app's `capture` command. That
 * command is same-origin, so no CSP `connect-src` widening is needed and the bridge keeps its
 * default policy. The real bridge is the one the stub saved before it replaced `window.crust`.
 */

import { DOM_HELPERS } from "./wrap-driver-helpers.ts";

/** A `<script>` body, run after the template's scripts so the page's boot has happened. */
export function captureDriver(): string {
	const head = `<script>(async function () {
	var real = window.__realCrust;
`;
	const tail = `		if (real) {
			try { await real.invoke("capture", { error: String((error && error.message) || error) }); } catch (ignored) {}
		}
	}
})();</script>`;
	return head + DOM_HELPERS + "\n" + SEQUENCE + tail;
}

const SEQUENCE = `	try {
		await until(function () { return tabs().length === 1; });
		// Let the opening animation finish, so the capture is the settled chrome.
		await wait(500);
		if (!real || typeof real.invoke !== "function") {
			throw new Error("the stub saw no real bridge to capture with");
		}
		var shot = await real.invoke("window", "capture", { label: "main" });
		if (!shot || shot.ok === false) {
			throw new Error("window.capture refused: " + JSON.stringify(shot));
		}
		// The invoke body is capped at 1 MB, so the base64 goes over in parts.
		var png = String(shot.png || "");
		var step = 400000;
		for (var at = 0; at < png.length; at += step) {
			await real.invoke("capture", {
				part: png.slice(at, at + step),
				done: at + step >= png.length
			});
		}
	} catch (error) {`;