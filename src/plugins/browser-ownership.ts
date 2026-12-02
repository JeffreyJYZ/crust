/**
 * Which window opened which `browser` surface, so a surface command cannot be aimed at another
 * window's surface (B2).
 *
 * The surface label is the caller's own string and the platform keys surfaces by it, so nothing in
 * the adapter can tell one window's "docs" from another's. The plugin saw the opener, so it records
 * the owner here: the credential-bound `ctx.owner`, never the page's `ctx.window` hint.
 *
 * An entry with no recorded owner is a direct host call (no credential, no owner), and stays
 * allowed — the host is the app talking to itself. A page's own surface always carries one.
 */
export interface SurfaceOwnership {
	/** Remember which window opened `label`. An absent owner records nothing (host call). */
	claim(label: string, owner: string | undefined): void;
	/**
	 * Whether this caller may act on `label`. `page` is the presenting credential (`ctx.pageId`):
	 * a caller with none is the host itself. A caller that presented a credential must match the
	 * owner recorded at `open`, including when its own label is absent — an unlabelled page is not
	 * a licence to act on every surface.
	 */
	allowed(label: string, owner: string | undefined, page: string | undefined): boolean;
	/** Forget a surface, so a label reused later does not inherit the old owner. */
	release(label: string): void;
}

import type { BrowserFailure } from "./browser-types";

/**
 * An unknown surface is `not-found`, not a silent no-op. Also the refusal for a surface another
 * window opened: a page must not be able to tell "another window has a surface called docs" from
 * "no surface exists".
 */
export function absent(label: string, command: string): BrowserFailure {
	return {
		ok: false,
		code: "not-found",
		message: `browser.${command}: no surface called ${JSON.stringify(label)} is open`,
	};
}

export function surfaceOwnership(): SurfaceOwnership {
	const owners = new Map<string, string | undefined>();
	return {
		claim(label, owner) {
			owners.set(label, owner);
		},
		allowed(label, owner, page) {
			// No credential means the host itself (in-process `app.invoke`), which owns every surface
			// it opened and may act on any. Every page arrives with one, so a page cannot borrow it.
			if (page === undefined) return true;
			if (!owners.has(label)) return true;
			return owners.get(label) === owner;
		},
		release(label) {
			owners.delete(label);
		},
	};
}
