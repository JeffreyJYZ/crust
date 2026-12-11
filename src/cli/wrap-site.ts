/**
 * The `--site` crawl: the entry document, then every same-origin page its `<a>`/`<area>` links name,
 * bounded by depth, page count and total bytes.
 *
 * Each page is bundled, not copied: `wrap-bundle-page.ts` writes it and takes its assets exactly as
 * the single-page path does, so a page reached twice is fetched once, a directory-shaped path still
 * writes `index.html`, and a root-absolute asset still lands at the bridge root. This file owns the
 * queue, the three caps and one count per skip reason.
 *
 * Nothing is dropped quietly: a link that leaves the origin is counted and named, a page beyond the
 * depth, past the page cap, over the byte cap, answering non-HTML or failing is a named skip, and
 * zero pages written fails the run the way zero assets already fails.
 */

import { type AssetContext, scaffoldPaths } from "./wrap-bundle-assets.ts";
import { sameOrigin } from "./wrap-bundle-fetch.ts";
import type { BundleNote } from "./wrap-bundle-fetch.ts";
import { bundleDocument } from "./wrap-bundle-page.ts";
import type { PageRead } from "./wrap-page.ts";
import type { PageSkip, SiteReport } from "./wrap-site-report.ts";
import { refusalSummary } from "./wrap-site-report.ts";
import { type Candidate, keyOf, readDocument } from "./wrap-site-read.ts";

/** Depth, page count and total bytes: what a crawl may take. */
export interface SiteCaps {
	/** Levels below the entry page. `0` is the entry page alone, `1` the entry and its links. */
	depth: number;
	/** Pages written before the rest are skipped and named. */
	maxPages: number;
	/** Bytes of documents and assets together. */
	maxBytes: number;
}

/** `--site` alone: depth 1, 50 pages, 64 MiB. A crawl is bounded unless the user says otherwise. */
export const SITE_DEFAULT_DEPTH = 1;
export const SITE_DEFAULT_PAGES = 50;
export const SITE_DEFAULT_BYTES = 64 * 1024 * 1024;

/** What a crawl wrote, and the report the command prints. */
export interface SiteResult {
	/** The entry document's bundle path relative to `public/`, which the SPA fallback names. */
	entry: string;
	/** Every written file, relative to the project. */
	files: string[];
	/** Every asset skip and cross-origin note the bundler collected. */
	notes: BundleNote[];
	report: SiteReport;
}

export type SiteOutcome =
	| { ok: true; value: SiteResult }
	| { ok: false; message: string };

/**
 * Bundle `url` and every same-origin page it reaches within `caps`.
 *
 * `page` is the command's one read of the entry document; every other page is fetched here. A
 * directory-shaped path writes `index.html` through `bundleDocument`, so the test for that case
 * exercises the same placement the single-page path uses.
 */
export async function crawlSite(
	url: string,
	root: string,
	caps: SiteCaps,
	page?: PageRead,
): Promise<SiteOutcome> {
	const origin = new URL(url).origin;
	const notes: BundleNote[] = [];
	const files: string[] = [];
	const total = { bytes: 0, assets: 0 };
	const state: AssetContext = {
		root,
		pageUrl: url,
		origin,
		notes,
		files,
		total,
		text: new Map<string, string>(),
		seen: new Set<string>(),
		reserved: await scaffoldPaths(),
		byteCap: caps.maxBytes,
	};

	const skipped: PageSkip[] = [];
	const external = new Set<string>();
	const externalSeen = new Set<string>();
	const queued = new Set<string>([keyOf(url)]);
	const queue: Candidate[] = [{ url: keyOf(url), depth: 0, page }];
	let pages = 0;
	let entry: string | undefined;

	/** Queue one link, or name the skip that stops it. Duplicates are taken once. */
	const consider = (link: string, depth: number): void => {
		if (!sameOrigin(link, url)) {
			external.add(new URL(link).host);
			if (externalSeen.has(link)) return;
			externalSeen.add(link);
			skipped.push({ url: link, reason: "external" });
			return;
		}
		const key = keyOf(link);
		if (queued.has(key)) return;
		queued.add(key);
		if (depth > caps.depth) {
			skipped.push({ url: link, reason: "depth", detail: `depth ${caps.depth}` });
			return;
		}
		queue.push({ url: key, depth });
	};

	while (queue.length > 0) {
		const candidate = queue.shift()!;
		if (pages >= caps.maxPages) {
			skipped.push({
				url: candidate.url,
				reason: "cap",
				detail: `${caps.maxPages} pages`,
			});
			continue;
		}
		const read = await readDocument(candidate);
		if ("skip" in read) {
			skipped.push(read.skip);
			continue;
		}
		if (total.bytes + read.bytes > caps.maxBytes) {
			skipped.push({
				url: candidate.url,
				reason: "bytes",
				detail: `${caps.maxBytes} bytes`,
			});
			continue;
		}
		const written = await bundleDocument(state, candidate.url, read.html, {
			anchors: false,
		});
		pages++;
		entry ??= written.bundle;
		for (const link of written.links) consider(link, candidate.depth + 1);
	}

	const report: SiteReport = {
		pages,
		assets: total.assets,
		bytes: total.bytes,
		skipped,
		externalHosts: [...external].sort(),
	};
	if (pages === 0 || entry === undefined) {
		return {
			ok: false,
			message: `cannot bundle ${url} as a site, ${refusalSummary(report)}`,
		};
	}
	return { ok: true, value: { entry, files, notes, report } };
}
