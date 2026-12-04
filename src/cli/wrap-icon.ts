/**
 * An icon's bytes, or the note that says why it was skipped.
 *
 * Kept apart from `wrap-page.ts` so that file stays under the 200-line cap; the icon read is a
 * separate fetch with its own cap, not part of the page read.
 */

import { FETCH_TIMEOUT_MS, ICON_BYTE_CAP, readCapped } from "./wrap-page.ts";

/** An icon's bytes, or a note for the user when it could not be read. */
export async function readIcon(
	url: string,
): Promise<{ bytes: Uint8Array; note?: undefined } | { bytes: undefined; note: string }> {
	// Only http(s) is fetchable as a file; a `data:` icon is already inline.
	if (!url.startsWith("http://") && !url.startsWith("https://")) {
		return { bytes: undefined, note: `icon skipped — ${url} is not an http(s) URL` };
	}
	try {
		const response = await fetch(url, {
			redirect: "follow",
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!response.ok) {
			return { bytes: undefined, note: `icon skipped — ${response.status} for ${url}` };
		}
		const read = await readCapped(response.body, ICON_BYTE_CAP);
		if (read.bytes.byteLength === 0)
			return { bytes: undefined, note: `icon skipped — empty response for ${url}` };
		return { bytes: read.bytes };
	} catch (caught) {
		const reason = caught instanceof Error ? caught.message : String(caught);
		return { bytes: undefined, note: `icon skipped — ${reason}` };
	}
}
