/**
 * Window-close notification for browser surfaces. Each browser adapter registers a teardown keyed by
 * the native window instance that owned its surfaces; the three window adapters call it from `close`.
 * Without this, an orphaned remote webview stayed alive until the next browser command touched it,
 * and a window recreated under the same label inherited the old surfaces.
 */
type Release = (owner: string) => void;

const releases = new Set<Release>();

/** Register one adapter's close-path teardown; returns the unregister for tests. */
export function registerBrowserRelease(release: Release): () => void {
	releases.add(release);
	return () => releases.delete(release);
}

/** Tell every adapter that this native window instance is gone. */
export function releaseBrowserOwner(owner: string | number | bigint): void {
	for (const release of releases) {
		try {
			release(String(owner));
		} catch {
			// One adapter's failed release must not keep the others from tearing down.
		}
	}
}
