/**
 * The one rule for resolving a relative `window.create` URL on every platform.
 *
 * The plugin appends the document token BEFORE the native adapter joins a relative reference to a
 * base. A base taken from any tracked window therefore chooses who receives the credential. Only a
 * base the bridge owns may be used: a window opened at a foreign URL must never become that base.
 *
 * Under `crust dev`, or in a unit double, no bridge token is recorded at all. There the only
 * acceptable fallback is a loopback origin, which is the local dev server the app itself loaded.
 * Once a bridge has been recorded the fallback is gone and only `isBridgeOrigin` passes.
 */
import { currentBridgeToken, isBridgeOrigin } from "@/bridge/window-identity.ts";
import { WindowAdapterError } from "@/plugins/window";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function trusted(url: string): boolean {
	if (isBridgeOrigin(url)) return true;
	if (currentBridgeToken() !== undefined) return false;
	try {
		return LOOPBACK.has(new URL(url).hostname);
	} catch {
		return false;
	}
}

/** The first bridge-owned tracked URL as an absolute base; a named refusal when there is none. */
export function bridgeDocumentBase(urls: Iterable<string | undefined>): URL {
	for (const url of urls) {
		if (url === undefined || !/^https?:/i.test(url) || !trusted(url)) continue;
		try {
			return new URL(url);
		} catch {
			continue;
		}
	}
	throw new WindowAdapterError(
		"handler-error",
		"crust: window.create needs an absolute url, or a bridge origin to resolve a relative one — no open window is on the app's bridge origin",
	);
}

/**
 * Join a relative reference to that base. The second check catches a reference that changes origin
 * during resolution, so the base that was validated is also the origin of the final navigation.
 */
export function resolveBridgeDocument(url: string | undefined, base: () => URL): string {
	if (url !== undefined && /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) return url;
	const chosen = base();
	const resolved = new URL(url ?? "/", chosen);
	if (resolved.origin !== chosen.origin) {
		throw new WindowAdapterError(
			"handler-error",
			"crust: window.create relative url resolved off the app's bridge origin",
		);
	}
	return resolved.toString();
}
