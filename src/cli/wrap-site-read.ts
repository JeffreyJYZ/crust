/**
 * One candidate page of the `--site` crawl: its dedupe key, and the read that says whether it is a
 * document this bundle may write.
 *
 * Kept apart from `wrap-site.ts` at the line cap and on the seam the two already have: this file is
 * one page's fetch and validation, that file is the queue and the caps. Every refusal here becomes a
 * named skip rather than a thrown error, because one bad page must not end the crawl.
 */

import {
	BUNDLE_PAGE_BYTE_CAP,
	fetchCapped,
	isHtml,
	reason,
} from "./wrap-bundle-fetch.ts";
import { decoder } from "./wrap-bundle-assets.ts";
import type { PageRead } from "./wrap-page.ts";
import type { PageSkip } from "./wrap-site-report.ts";

/** One page waiting to be read, and how far below the entry it was found. */
export interface Candidate {
	url: string;
	depth: number;
	/** The command's own read of the entry page, so it is fetched once. */
	page?: PageRead;
}

/** A page's URL without its fragment: the crawl's dedupe key and the plan's own wording. */
export function keyOf(url: string): string {
	const parsed = new URL(url);
	parsed.hash = "";
	return parsed.toString();
}

/** One fetched document, or the skip that stands in its place. */
export type DocumentRead = { html: string; bytes: number } | { skip: PageSkip };

/** Read and validate one candidate: HTML, under the page cap, not truncated. */
export async function readDocument(candidate: Candidate): Promise<DocumentRead> {
	const url = candidate.url;
	const page = candidate.page;
	let bytes: Uint8Array | undefined;
	let contentType = "";
	let truncated = false;
	if (page?.bytes !== undefined) {
		bytes = page.bytes;
		contentType = page.contentType ?? "";
		truncated = page.truncated === true;
	} else if (page?.skipped !== undefined) {
		return { skip: { url, reason: "error", detail: page.skipped } };
	} else {
		try {
			const fetched = await fetchCapped(url, BUNDLE_PAGE_BYTE_CAP);
			bytes = fetched.bytes;
			contentType = fetched.contentType;
			truncated = fetched.truncated;
		} catch (caught) {
			// `fetchCapped` answers a non-2xx as `"404 Not Found"`, which is the named skip here.
			return { skip: { url, reason: "error", detail: reason(caught) } };
		}
	}
	if (bytes === undefined) return { skip: { url, reason: "error", detail: "no body" } };
	if (!isHtml(contentType, url)) {
		return { skip: { url, reason: "non-html", detail: contentType || "no content type" } };
	}
	if (truncated) {
		return {
			skip: { url, reason: "bytes", detail: `longer than ${BUNDLE_PAGE_BYTE_CAP} bytes` },
		};
	}
	return { html: decoder.decode(bytes), bytes: bytes.byteLength };
}
