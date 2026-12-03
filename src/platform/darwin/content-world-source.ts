/**
 * The two scripts the content-world bridge is made of, as source text.
 *
 * They are strings rather than functions because both are injected as `WKUserScript` bodies, and a
 * function's own source would carry its module scope into a world that has none. They talk to each
 * other over DOM events carrying JSON *strings*, because the DOM is shared between worlds while the
 * JS object graph is not: a string is the one value that crosses safely.
 *
 * The isolated half lives in `content-world-isolated-source.ts` and is re-exported here, so every
 * existing import of `CONTENT_WORLD_SOURCE` from this module keeps resolving.
 */

import { PAGE_CONSOLE_SOURCE } from "../../bridge/page-console.ts";

export { CONTENT_WORLD_SOURCE } from "./content-world-isolated-source.ts";

/**
 * Runs in the page's own world at document start, before any page script.
 *
 * It defines exactly one function: `window.crustInvoke(plugin, command, args)`, resolving with the
 * `{ ok, result }` / `{ ok: false, error }` envelope. Page script can call every command the window
 * is granted; it cannot read the token, and replacing this function buys nothing, because the world
 * that owns the credential is not reached by the page.
 *
 * The console tap travels in the same script rather than a third `WKUserScript`: both halves are
 * page-world document-start work, and one script is what keeps a webview's controller holding the
 * count `content-world.ts` reads as its install state.
 */
const PAGE_INVOKE_SOURCE = `(function () {
	if (typeof window.crustInvoke === "function") return;
	var seq = 0;
	var waiting = Object.create(null);
	document.addEventListener("crust:res", function (event) {
		var reply;
		try { reply = JSON.parse(event.detail); } catch (error) { return; }
		var settle = waiting[reply.id];
		if (typeof settle !== "function") return;
		delete waiting[reply.id];
		settle(reply);
	});
	window.crustInvoke = function (plugin, command, args) {
		return new Promise(function (resolve) {
			var id = "crust-" + ++seq;
			waiting[id] = resolve;
			document.dispatchEvent(new CustomEvent("crust:req", {
				detail: JSON.stringify({
					id: id,
					plugin: plugin,
					command: command,
					args: args === undefined ? null : args
				})
			}));
		});
	};
})();`;

/**
 * The one page-world script: the console tap first, then the invoke bridge. Two IIFEs rather than
 * one, so the tap installs even when `crustInvoke` is already there — a page that reloaded into a
 * second document still gets its first console line recorded.
 */
export const PAGE_BRIDGE_SOURCE = `${PAGE_CONSOLE_SOURCE}\n${PAGE_INVOKE_SOURCE}`;
