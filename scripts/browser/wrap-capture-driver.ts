/**
 * The capture run's page script: wait for the real surface, then take crust's own two captures in
 * both schemes and hand each PNG to the app's `capture` command.
 *
 * This document carries no stub, so the page's own controller drives the real bridge and a native
 * surface exists. The theme is set through the app's own plugin, so `prefers-color-scheme` really
 * flips rather than the proof faking a palette.
 *
 * Two pictures per scheme because the surface is a native sibling: `window.capture` is the bar over
 * the chrome's webview, `browser.capture` is the embedded page. The runner composites them, which
 * is what a person sees. The command is same-origin, so no CSP `connect-src` widening is needed and
 * the bridge keeps its default policy.
 */

/** A `<script>` body, run after the template's scripts so the page's boot has happened. */
export function captureDriver(): string {
	return `<script>(async function () {
	var crust = window.crust;
	var wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
	// The surface exists only once the controller's own browser.open answered, so poll for it.
	var surfaceUp = async function () {
		for (var at = 0; at < 40; at++) {
			try {
				var answer = await crust.invoke("browser", "state", { label: "main" });
				if (answer && answer.ok !== false) return true;
			} catch (ignored) {}
			await wait(100);
		}
		return false;
	};
	// One invoke body is capped at 1 MB, so each base64 PNG goes over in parts.
	var send = async function (scheme, image, png) {
		var step = 400000;
		for (var at = 0; at < png.length; at += step) {
			await crust.invoke("capture", {
				scheme: scheme,
				image: image,
				part: png.slice(at, at + step),
				done: at + step >= png.length
			});
		}
	};
	var shoot = async function (scheme) {
		await crust.invoke("theme", "set", { appearance: scheme });
		await wait(400);
		var chrome = await crust.invoke("window", "capture", { label: "main" });
		if (!chrome || chrome.ok === false) {
			throw new Error("window.capture refused: " + JSON.stringify(chrome));
		}
		var surface = await crust.invoke("browser", "capture", { label: "main" });
		if (!surface || surface.ok === false) {
			throw new Error("browser.capture refused: " + JSON.stringify(surface));
		}
		await send(scheme, "chrome", String(chrome.png || ""));
		await send(scheme, "surface", String(surface.png || ""));
	};
	try {
		await crust.ready;
		if (!(await surfaceUp())) throw new Error("no surface opened; the chrome booted but placed none");
		// Let the bar and the page paint, so the frame is settled rather than pre-paint.
		await wait(600);
		await shoot("light");
		await shoot("dark");
	} catch (error) {
		try { await crust.invoke("capture", { error: String((error && error.message) || error) }); } catch (ignored) {}
	}
})();</script>`;
}
