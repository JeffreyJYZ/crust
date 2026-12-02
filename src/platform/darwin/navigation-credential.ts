/**
 * Reattaching the document credential on a native navigation.
 *
 * The isolated-world script scrubs `?token=` from the page-visible URL, so a later `reload()` or a
 * `loadUrl()` to another bridge document would ask the document route for a URL with no credential
 * and answer 401. A cookie would put one window's token in reach of every same-origin page, so the
 * credential is reattached in the native navigation path instead, and only for a target on this
 * bridge's origin. The page never sees the token again: the isolated script scrubs the new document
 * at start, exactly as it did the first one.
 */
import { isBridgeOrigin, tokenFromSearch } from "@/bridge/window-identity.ts";
import type { DarwinPlatform } from "./platform.ts";

type Windows = Pick<DarwinPlatform, "windowLabels" | "windowUrl">;

let windows: Windows | undefined;

/** `DarwinPlatform` registers itself; the navigation adapter is built without a platform handle. */
export function bindNavigationWindows(source: Windows): void {
	windows = source;
}

/**
 * The credential the bridge originally handed this window's document. It is minted per window and
 * bound to that window's label; a closed window's entry is pruned, so a stale token cannot be read.
 */
export function documentCredential(label?: string): string | undefined {
	if (windows === undefined) return undefined;
	const labels = windows.windowLabels();
	const chosen = label ?? labels[0];
	if (chosen === undefined || !labels.includes(chosen)) return undefined;
	const url = windows.windowUrl(chosen);
	if (url === undefined) return undefined;
	try {
		return tokenFromSearch(new URL(url).search);
	} catch {
		return undefined;
	}
}

/**
 * The URL a native navigation should actually request. A foreign origin is returned byte-exact and
 * gets no credential; so does a bridge document when no token is available (a dev Vite page).
 */
export function navigationCredentialUrl(
	url: string | undefined,
	credential: () => string | undefined,
): string | undefined {
	if (url === undefined || !isBridgeOrigin(url)) return url;
	const token = credential();
	if (token === undefined || token.length === 0) return url;
	try {
		const target = new URL(url);
		target.searchParams.set("token", token);
		return target.toString();
	} catch {
		return url;
	}
}
