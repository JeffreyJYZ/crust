/**
 * The offline bundler `crust wrap --offline` runs at scaffold time: one page read, then every
 * same-origin asset that page names, each written at the path its URL names under `public/site/`.
 *
 * Root-absolute and same-origin references are rewritten to the bundle prefix by `wrap-rewrite.ts`
 * so they resolve inside `public/site/`, which is where the surface loads the document from. A
 * relative reference needs no rewriting: it already resolves against the document's own path.
 *
 * Three caps, applied in `wrap-bundle-assets.ts`: a count, a per-asset byte ceiling and a total.
 * Every cap that bites is named in the output rather than silently truncating, and a cross-origin
 * asset is reported as the honest limitation it is.
 */

import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { assetTaker, type Deferred, decoder, encoder } from "./wrap-bundle-assets.ts";
import {
	BUNDLE_PAGE_BYTE_CAP,
	type BundleNote,
	type BundleResult,
	type Fetched,
	fetchCapped,
	isHtml,
	reason,
	SITE_DIR,
	write,
} from "./wrap-bundle-fetch.ts";
import type { PageRead } from "./wrap-page.ts";
import { pageBundlePath, refsInCss, refsInHtml } from "./wrap-refs.ts";
import { rewriteHtml } from "./wrap-rewrite.ts";

export type { BundleNote, BundleResult } from "./wrap-bundle-fetch.ts";

export type BundleOutcome = { ok: true; value: BundleResult } | { ok: false; message: string };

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
	const site = join(root, SITE_DIR);
	const notes: BundleNote[] = [];
	const files: string[] = [];
	const total = { bytes: 0, assets: 0 };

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
			return { ok: false, message: `cannot bundle ${url}, ${reason(caught)}` };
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
	await mkdir(site, { recursive: true });
	const pageBytes = encoder.encode(rewriteHtml(decoder.decode(fetched.bytes), origin));
	files.push(await write(root, `${SITE_DIR}/${entry}`, pageBytes));
	total.bytes += pageBytes.byteLength;

	// The source text of each CSS or HTML asset, keyed by its URL, so the second pass reads its
	// own targets from here rather than back off disk.
	const text = new Map<string, string>();
	const take = assetTaker({ root, pageUrl: url, origin, notes, files, total, text });

	const queue = refsInHtml(decoder.decode(fetched.bytes), url);
	const seen = new Set<string>([url]);
	const deferred: Deferred[] = [];
	while (queue.length > 0) {
		const target = queue.shift()!;
		if (seen.has(target)) continue;
		seen.add(target);
		const taken = await take(target);
		if (taken !== undefined) deferred.push(taken);
	}

	// A stylesheet's `url(...)` targets and a bundled page's own references, one level deep.
	for (const { target, kind } of deferred) {
		const source = text.get(target);
		if (source === undefined) continue;
		const refs = kind === "css" ? refsInCss(source, target) : refsInHtml(source, target);
		for (const nested of refs) {
			if (seen.has(nested)) continue;
			seen.add(nested);
			await take(nested);
		}
	}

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
