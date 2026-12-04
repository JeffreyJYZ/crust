/**
 * The page the first-click proof wraps: one link at a fixed point, bundled into `/site/index.html`.
 * The driver is a same-origin script appended to the chrome page; it opens that bundle as a surface,
 * posts a real mouse down/up at the link's window coordinates, and reports the surface's own state
 * before and after. The app page's URL is reported too, so the two cannot be confused.
 */

/** One same-origin stylesheet, so `crust wrap --offline` has an asset to bundle. */
export const STYLE_CSS = "html,body{margin:0}#go{position:absolute;left:20px;top:20px}";

/** One same-origin script, so the offline bundler has a script to bundle. */
export const APP_JS = "window.__firstClickAsset = true;";

/** The page: the link, the two assets. No inline script: the bridge's CSP forbids it. */
export function pageHtml(): string {
	return (
		`<!doctype html><html><head><meta charset="utf-8"><title>first click</title>` +
		`<link rel="stylesheet" href="/style.css"></head><body>` +
		`<a id="go" href="#target">go</a><script src="/app.js"></script></body></html>`
	);
}

/** The driver body, served as one same-origin script and appended to the chrome page. */
export function driverJs(): string {
	return `(function () {
	function post(body) {
		window.crust.invoke("app", "invoke", { name: "report", args: { body: JSON.stringify(body) } });
	}
	async function run() {
		await window.crust.ready;
		var chrome = document.getElementById("chrome");
		var headerHeight = Math.ceil(chrome.getBoundingClientRect().height);
		var surfaceHeight = window.innerHeight - headerHeight;
		var surfUrl = "/site/index.html";
		await window.crust.invoke("browser", "open", {
			label: "proof",
			url: surfUrl,
			insets: { top: headerHeight, right: 0, bottom: 0, left: 0 }
		});
		await new Promise(function (resolve) { setTimeout(resolve, 500); });
		var before = await window.crust.invoke("browser", "state", { label: "proof" });
		var pageBefore = location.href;
		var pageHasFocusBefore = document.hasFocus();
		var x = 20 + 5;
		var y = surfaceHeight - (20 + 5);
		var keyResult = await window.crust.invoke("testing", "makeKey", { label: "proof" });
		var clickResult = await window.crust.invoke("testing", "clickWindow", { label: "proof", x: x, y: y });
		var after = before;
		for (var i = 0; i < 20; i++) {
			await new Promise(function (resolve) { setTimeout(resolve, 50); });
			after = await window.crust.invoke("browser", "state", { label: "proof" });
			if (after && after.url !== before.url) break;
		}
		var pageAfter = location.href;
		var pageHasFocusAfter = document.hasFocus();
		post({
			stage: "answer",
			keyResult: keyResult,
			clickResult: clickResult,
			before: before,
			after: after,
			pageBefore: pageBefore,
			pageAfter: pageAfter,
			pageHasFocusBefore: pageHasFocusBefore,
			pageHasFocusAfter: pageHasFocusAfter
		});
	}
	run().catch(function (error) {
		window.crust.invoke("app", "invoke", { name: "report", args: { body: JSON.stringify({ stage: "error", error: String(error) }) } });
	});
})();`;
}