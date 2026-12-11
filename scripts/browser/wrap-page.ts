/**
 * The wrap template's chrome page as the browser proof sees it: the files
 * `templates/wrap/public` ships, read from disk at run time, a stub `window.crust` that records
 * every call, and a driver that uses the page the way a person does.
 *
 * This module is the assembly point and the proof's only import surface; the template read, the
 * stub, the driver and the scratch app each live in their own file.
 */

import { driver } from "./wrap-driver.ts";
import { STUB } from "./wrap-stub.ts";
import type { Template } from "./wrap-template.ts";

export { configSource, freePort, mainSource } from "./wrap-app.ts";
export { POPUP_URL } from "./wrap-driver.ts";
export {
	readTemplate,
	SCRIPTS,
	type Template,
	WRAPPED_ORIGIN,
	WRAPPED_URL,
} from "./wrap-template.ts";

/** The document around the template's own body, with the stylesheets the template names. */
function documentHtml(template: Template, title: string, script: string, prelude: string): string {
	const head =
		`<meta charset="utf-8"><title>${title}</title>` +
		template.styles.map((href) => `<link rel="stylesheet" href="${href}">`).join("");
	return (
		`<!doctype html><html><head>${head}</head><body>` +
		`${prelude}${template.body}${script}</body></html>`
	);
}

/** One document: the stub, the template's own body (and its scripts), then the driver. */
export function pageHtml(
	template: Template,
	reportUrl: string,
	script: string = driver(reportUrl),
): string {
	return documentHtml(template, "Wrap page", script, STUB);
}

/**
 * The capture run's document: no stub, so the page's own controller drives the real bridge and a
 * real native surface exists for `browser.capture` to photograph.
 */
export function pageHtmlReal(template: Template, script: string): string {
	return documentHtml(template, "Wrap capture", script, "");
}
