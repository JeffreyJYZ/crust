/**
 * The offline bundler `crust wrap --offline` runs at scaffold time: one page read, then every
 * same-origin asset that page names, each placed by the spelling that referenced it.
 *
 * A root-absolute reference is written at the bridge root, which is where a runtime
 * `fetch("/_nuxt/...")` asks, and a relative one beside the document naming it under `public/site/`.
 * The entry document stays at `public/site/<path>/index.html`. Placement and the collision refusal
 * are `wrap-bundle-assets.ts`; the page write both modes share is `wrap-bundle-page.ts`; this file is
 * the fetch, the caps and the refusal when nothing was bundled.
 *
 * Three caps, applied in `wrap-bundle-assets.ts`: a count, a per-asset byte ceiling and a total.
 * Every cap that bites is named in the output rather than silently truncating, and a cross-origin
 * asset is reported as the honest limitation it is.
 */

import {
	type AssetContext,
	decoder,
	scaffoldPaths,
} from "./wrap-bundle-assets.ts";
import { bundleDocument } from "./wrap-bundle-page.ts";
import {
	BUNDLE_PAGE_BYTE_CAP,
	type BundleNote,
	type BundleResult,
	type Fetched,
	fetchCapped,
	isHtml,
	reason,
	TOTAL_BYTE_CAP,
} from "./wrap-bundle-fetch.ts";
import type { PageRead } from "./wrap-page.ts";
import { pageBundlePath, SITE_BUNDLE } from "./wrap-paths.ts";

export type { BundleNote, BundleResult } from "./wrap-bundle-fetch.ts";

export type BundleOutcome =
	| { ok: true; value: BundleResult }
	| { ok: false; message: string };

/**
 * Bundle `url` into `root` (the scaffold directory), writing under `public/site/`.
 *
 * Pass `page` when the caller has already read the document (the command reads it once for the
 * title and icon and hands it here); without it the page is fetched here. Either way the bytes come
 * from one GET.
 *
 * Refuses, `ok: false`, so the command exits non-zero, when the response is not HTML, when the
 * page cannot be read at all, when it is longer than the bundle's own page cap, or when it names no
 * same-origin asset: an app that loads nothing is worse than no app, because it looks like it worked.
 */
export async function bundlePage(
	url: string,
	root: string,
	page?: PageRead,
): Promise<BundleOutcome> {
	let fetched: Fetched;
	if (page?.bytes !== undefined) {
		fetched = {
			bytes: page.bytes,
			contentType: page.contentType ?? "",
			truncated: page.truncated === true,
		};
	} else if (page?.skipped !== undefined) {
		// The caller's one read failed; a second GET is the failure mode this avoids.
		return { ok: false, message: `cannot bundle ${url}, ${page.skipped}` };
	} else {
		try {
			fetched = await fetchCapped(url, BUNDLE_PAGE_BYTE_CAP);
		} catch (caught) {
			return {
				ok: false,
				message: `cannot bundle ${url}, ${reason(caught)}`,
			};
		}
	}
	if (!isHtml(fetched.contentType, url)) {
		const type = fetched.contentType || "no content type";
		return {
			ok: false,
			message:
				`cannot bundle ${url}, it answers ${type}, not HTML. --offline needs a page ` +
				"whose assets can be fetched, so pass an http(s) document URL",
		};
	}

	const origin = new URL(url).origin;
	const entry = pageBundlePath(new URL(url).pathname);
	// A truncated document is the one thing that must never be written: it renders wrong and
	// nothing in the scaffold says why. Refuse before the first byte reaches disk, and name the
	// cap that would have to rise.
	if (fetched.truncated) {
		return {
			ok: false,
			message:
				`cannot bundle ${url}, it is longer than the ${BUNDLE_PAGE_BYTE_CAP} byte page ` +
				"cap, so the bundle would be a truncated document that renders wrong. Nothing " +
				"was written; raise the cap or bundle a smaller page",
		};
	}

	const notes: BundleNote[] = [];
	const files: string[] = [];
	const total = { bytes: 0, assets: 0 };
	const reserved = await scaffoldPaths();
	// The entry document is the bundle's own, so a root asset may not take it either.
	reserved.add(`${SITE_BUNDLE}/${entry}`);
	const state: AssetContext = {
		root,
		pageUrl: url,
		origin,
		notes,
		files,
		total,
		text: new Map<string, string>(),
		seen: new Set<string>(),
		reserved,
		byteCap: TOTAL_BYTE_CAP,
	};
	await bundleDocument(state, url, decoder.decode(fetched.bytes));

	if (total.assets === 0) {
		return {
			ok: false,
			message:
				`cannot bundle ${url}, it names no same-origin asset, so the app would load ` +
				"a page with no script, style or image. --offline needs a page whose assets " +
				"are fetchable from its own origin",
		};
	}
	return { ok: true, value: { files, notes, entry, bytes: total.bytes } };
}
