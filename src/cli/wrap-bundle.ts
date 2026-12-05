/**
 * The offline bundler `crust wrap --offline` runs at scaffold time: one page read, then every
 * same-origin asset that page names, each written at the path its URL names under `public/site/`.
 *
 * Root-absolute and same-origin absolute references are rewritten to the bundle prefix so they
 * resolve inside `public/site/`; cross-origin references are left alone.
 *
 * Three caps, applied in `wrap-bundle-fetch.ts`: a count, a per-asset byte ceiling and a total.
 */

import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import {
	ASSET_BYTE_CAP,
	ASSET_COUNT_CAP,
	type BundleNote,
	type BundleResult,
	BUNDLE_PAGE_BYTE_CAP,
	type Fetched,
	fetchCapped,
	isHtml,
	reason,
	sameOrigin,
	SITE_DIR,
	TOTAL_BYTE_CAP,
	write,
} from "./wrap-bundle-fetch.ts";
import type { PageRead } from "./wrap-page.ts";
import { mirrorPath, pageBundlePath, refsInCss, refsInHtml } from "./wrap-refs.ts";
import { rewriteCss, rewriteHtml } from "./wrap-rewrite.ts";
export type { BundleNote, BundleResult } from "./wrap-bundle-fetch.ts";
export type BundleOutcome = { ok: true; value: BundleResult } | { ok: false; message: string };

/**
 * Bundle `url` into `root` (the scaffold directory), writing under `public/site/`.
 *
 * Pass `page` when the caller has already read the document (the command reads it once for the
 * title and icon and hands it here); without it the page is fetched here. Either way the bytes come
 * from one GET.
 *
 * Refuses — `ok: false`, so the command exits non-zero — when the response is not HTML, when the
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
	let bytes = 0;
	let assets = 0;

	let fetched: Fetched;
	if (page?.bytes !== undefined) {
		fetched = {
			bytes: page.bytes,
			contentType: page.contentType ?? "",
			truncated: page.truncated === true,
		};
	} else if (page?.skipped !== undefined) {
		// The caller's one read failed; a second GET is the failure mode this avoids.
		return { ok: false, message: `cannot bundle ${url} — ${page.skipped}` };
	} else {
		try {
			fetched = await fetchCapped(url, BUNDLE_PAGE_BYTE_CAP);
		} catch (caught) {
			return { ok: false, message: `cannot bundle ${url} — ${reason(caught)}` };
		}
	}
	if (!isHtml(fetched.contentType, url)) {
		const type = fetched.contentType || "no content type";
		return {
			ok: false,
			message:
				`cannot bundle ${url} — it answers ${type}, not HTML. --offline needs a page ` +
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
				`cannot bundle ${url} — it is longer than the ${BUNDLE_PAGE_BYTE_CAP} byte page ` +
				"cap, so the bundle would be a truncated document that renders wrong. Nothing " +
				"was written; raise the cap or bundle a smaller page",
		};
	}
	await mkdir(site, { recursive: true });
	const pageText = new TextDecoder().decode(fetched.bytes);
	const rewrittenPage = new TextEncoder().encode(rewriteHtml(pageText, url, origin));
	files.push(await write(root, `${SITE_DIR}/${entry}`, rewrittenPage));
	bytes += rewrittenPage.byteLength;

	// Original text of each fetched stylesheet, keyed by its URL, so the second pass can read
	// its `url(...)` targets without re-reading from disk.
	const cssText = new Map<string, string>();
	// One asset, every cap applied, every skip named. Returns the URL when it was a stylesheet,
	// so the caller can queue its own `url(...)` targets for a second pass.
	const take = async (target: string): Promise<string | undefined> => {
		if (!sameOrigin(target, url)) {
			notes.push({ url: target, text: `cross-origin, not bundled — ${target}` });
			return undefined;
		}
		const relative = mirrorPath(new URL(target).pathname);
		if (relative === undefined) {
			notes.push({ url: target, text: `path cannot be mirrored, skipped — ${target}` });
			return undefined;
		}
		if (assets >= ASSET_COUNT_CAP) {
			notes.push({
				url: target,
				text: `asset cap ${ASSET_COUNT_CAP} reached, skipped — ${target}`,
			});
			return undefined;
		}
		let fetched: Fetched;
		try {
			fetched = await fetchCapped(target, ASSET_BYTE_CAP);
		} catch (caught) {
			notes.push({
				url: target,
				text: `fetch failed, skipped — ${target} (${reason(caught)})`,
			});
			return undefined;
		}
		if (fetched.bytes.byteLength >= ASSET_BYTE_CAP) {
			notes.push({
				url: target,
				text: `asset cap ${ASSET_BYTE_CAP} bytes reached, skipped — ${target}`,
			});
			return undefined;
		}
		if (bytes + fetched.bytes.byteLength > TOTAL_BYTE_CAP) {
			notes.push({
				url: target,
				text: `total cap ${TOTAL_BYTE_CAP} bytes reached, skipped — ${target}`,
			});
			return undefined;
		}
		const type = fetched.contentType.toLowerCase();
		const isCss = type.includes("css") || target.toLowerCase().endsWith(".css");
		const isHtmlAsset = type.includes("text/html") || type.includes("application/xhtml+xml");
		const originalText = new TextDecoder().decode(fetched.bytes);
		let bytesToWrite = fetched.bytes;
		if (isCss) {
			const rewritten = new TextEncoder().encode(rewriteCss(originalText, target, origin));
			bytesToWrite = rewritten;
			cssText.set(target, originalText);
		} else if (isHtmlAsset) {
			bytesToWrite = new TextEncoder().encode(rewriteHtml(originalText, target, origin));
		}
		files.push(await write(root, `${SITE_DIR}/${relative}`, bytesToWrite));
		bytes += bytesToWrite.byteLength;
		assets++;
		return isCss ? target : undefined;
	};

	const queue = refsInHtml(new TextDecoder().decode(fetched.bytes), url);
	const seen = new Set<string>([url]);
	const css: string[] = [];
	while (queue.length > 0) {
		const target = queue.shift()!;
		if (seen.has(target)) continue;
		seen.add(target);
		const sheet = await take(target);
		if (sheet !== undefined) css.push(sheet);
	}

	// A stylesheet's own `url(...)` targets are same-origin refs too, one level deep.
	for (const sheet of css) {
		const source = cssText.get(sheet);
		if (source === undefined) continue;
		for (const target of refsInCss(source, sheet)) {
			if (seen.has(target)) continue;
			seen.add(target);
			await take(target);
		}
	}

	if (assets === 0) {
		return {
			ok: false,
			message:
				`cannot bundle ${url} — it names no same-origin asset, so the app would load ` +
				"a page with no script, style or image. --offline needs a page whose assets " +
				"are fetchable from its own origin",
		};
	}
	return { ok: true, value: { files, notes, entry, bytes } };
}
