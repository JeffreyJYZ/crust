/**
 * One document of an offline bundle, and every reference it names: the half `--offline` and `--site`
 * share.
 *
 * The single-page path and the crawl write a page the same way, so neither owns a copy. The page is
 * rewritten against the wrapped origin and written at its own path, `site/<path>/index.html` for a
 * path that names a directory; its assets are taken through the caps in `wrap-bundle-assets.ts`; and
 * a bundled stylesheet or nested document gets its own references taken one level deep.
 *
 * `--site` passes `anchors: false` for the asset pass: an `<a>` is a page to crawl, and fetching it
 * here would both double the GET and place the same bytes at a second path.
 */

import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import {
	type AssetContext,
	assetTaker,
	type Deferred,
	encoder,
} from "./wrap-bundle-assets.ts";
import { SITE_DIR, write } from "./wrap-bundle-fetch.ts";
import { pageBundlePath, SITE_BUNDLE } from "./wrap-paths.ts";
import { linksInHtml, refsInCss, refsInHtml } from "./wrap-refs.ts";
import { rewriteHtml } from "./wrap-rewrite.ts";

/** What one bundled document wrote, and the links it named. */
export interface PageWritten {
	/** The document's bundle path relative to `public/`, e.g. `site/news/index.html`. */
	bundle: string;
	/** Bytes written for the document itself, after rewriting. */
	bytes: number;
	/** Absolute `<a>`/`<area>` hrefs, fragment stripped: the crawl's queue. */
	links: string[];
}

/**
 * Write one document and take its assets. `html` is the document's own text; the caller has already
 * applied the page cap, so nothing here may be truncated. Every counter lives in `ctx` so the caps
 * stay one count across a whole bundle rather than a tally per page.
 */
export async function bundleDocument(
	ctx: AssetContext,
	url: string,
	html: string,
	options: { anchors?: boolean } = {},
): Promise<PageWritten> {
	await mkdir(join(ctx.root, SITE_DIR), { recursive: true });
	const bundle = `${SITE_BUNDLE}/${pageBundlePath(new URL(url).pathname)}`;
	const bytes = encoder.encode(rewriteHtml(html, ctx.origin));
	// The document keeps its own name: no asset may take it, and its own path is never fetched.
	ctx.reserved.add(bundle);
	ctx.seen.add(bundle);
	ctx.files.push(await write(ctx.root, `public/${bundle}`, bytes));
	ctx.total.bytes += bytes.byteLength;

	const take = assetTaker(ctx);
	const deferred: Deferred[] = [];
	for (const ref of refsInHtml(html, url, { anchors: options.anchors })) {
		const taken = await take(ref, bundle);
		if (taken !== undefined) deferred.push(taken);
	}

	// A stylesheet's `url(...)` targets and a bundled page's own references, one level deep.
	for (const asset of deferred) {
		const source = ctx.text.get(asset.bundle);
		if (source === undefined) continue;
		const nested =
			asset.kind === "css"
				? refsInCss(source, asset.url)
				: refsInHtml(source, asset.url);
		for (const ref of nested) await take(ref, asset.bundle);
	}

	return { bundle, bytes: bytes.byteLength, links: linksInHtml(html, url) };
}
