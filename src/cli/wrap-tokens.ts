/**
 * The token table `crust wrap` substitutes into `templates/wrap/crust.config.ts`.
 *
 * Kept out of `wrap.ts` on the seam the template already has: the command decides what the app is,
 * this decides what the config says about it. `{{browser_tail}}` is the one cell `--site` owns, and
 * it is empty for every other run so a plain wrap compiles to strict serving.
 */

import { nameTokens } from "./scaffold.ts";
import { grantNames, renderCapabilities } from "./wrap-actions.ts";
import type { PageRead } from "./wrap-page.ts";
import type { SiteResult } from "./wrap-site.ts";

export interface WrapTokenInput {
	/** The display name, which is also the package name's source. */
	name: string;
	/** The wrapped origin, used as the surface origin unless the bundle loads locally. */
	origin: string;
	/** The command's one page read. */
	page: PageRead;
	/** The bundle's entry document relative to `public/`, when one was written. */
	entry?: string;
	/** The `--site` crawl, when it ran: only it sets the SPA fallback. */
	site: SiteResult | undefined;
	/** Every action the template's own page calls. */
	actions: Iterable<string>;
}

/** Every token `templates/wrap` can carry, with `--site`'s fallback cell. */
export function wrapTokens(input: WrapTokenInput): Record<string, string> {
	const { name, origin, page, entry, site, actions } = input;
	return {
		...nameTokens(name),
		// A bundle is served from the app's own origin, named `"self"`; a remote page names its own.
		"{{origin}}": entry === undefined ? origin : "self",
		// The URL body for the page's JS string: JSON.stringify escaped, quotes stripped.
		// Bundled, the surface loads the entry relative to the app's own origin.
		"{{url_text}}": JSON.stringify(entry === undefined ? page.finalUrl : `/${entry}`).slice(
			1,
			-1,
		),
		"{{icon_line}}": "",
		"{{capabilities}}": renderCapabilities(actions),
		"{{grant_names}}": grantNames(actions),
		// A `--site` bundle answers an uncrawled client-side route with its entry shell. The value is
		// relative to `public/`, which is where the bridge resolves an asset path.
		"{{browser_tail}}": site === undefined ? "" : `, spaFallback: "${site.entry}"`,
	};
}
