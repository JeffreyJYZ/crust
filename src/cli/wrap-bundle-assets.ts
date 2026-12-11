/**
 * One asset of an offline bundle: fetch it under the three caps, rewrite it when it is a document or
 * a stylesheet, write it under `public/site/`, and say whether its own references need a second pass.
 *
 * Split from `wrap-bundle.ts` at the line cap and on the seam the two files already share: this half
 * is the per-asset policy (caps, skips, rewriting) and that half is the page, the queue and the
 * refusal when nothing was bundled. The counters are the caller's, handed in, so the caps remain one
 * count across both halves rather than a second tally that can disagree.
 */

import {
	ASSET_BYTE_CAP,
	ASSET_COUNT_CAP,
	type BundleNote,
	type Fetched,
	fetchCapped,
	reason,
	sameOrigin,
	SITE_DIR,
	TOTAL_BYTE_CAP,
	write,
} from "./wrap-bundle-fetch.ts";
import { mirrorPath } from "./wrap-refs.ts";
import { rewriteCss, rewriteHtml } from "./wrap-rewrite.ts";

export const decoder = new TextDecoder();
export const encoder = new TextEncoder();

/** One asset whose own references are worth a second pass, and the kind that says how to read it. */
export type Deferred = { target: string; kind: "css" | "html" };

/** What one asset pass needs from the caller, including the counters the caps are measured with. */
export interface AssetContext {
	root: string;
	/** The wrapped page's own URL: what `sameOrigin` compares every candidate against. */
	pageUrl: string;
	origin: string;
	notes: BundleNote[];
	/** Every written path so far, owned by the caller: it reports the bundle's file list. */
	files: string[];
	/** Bytes written and assets taken so far, owned by the caller so both halves share one count. */
	total: { bytes: number; assets: number };
	/** Source text of every CSS and HTML asset, so the second pass never reads back off disk. */
	text: Map<string, string>;
}

/** One `target`, every cap applied, every skip named. */
export function assetTaker(ctx: AssetContext) {
	const { root, pageUrl, origin, notes, files, total, text } = ctx;
	return async (target: string): Promise<Deferred | undefined> => {
		if (!sameOrigin(target, pageUrl)) {
			notes.push({ url: target, text: `cross-origin, not bundled, ${target}` });
			return undefined;
		}
		const relative = mirrorPath(new URL(target).pathname);
		if (relative === undefined) {
			notes.push({ url: target, text: `path cannot be mirrored, skipped, ${target}` });
			return undefined;
		}
		if (total.assets >= ASSET_COUNT_CAP) {
			notes.push({
				url: target,
				text: `asset cap ${ASSET_COUNT_CAP} reached, skipped, ${target}`,
			});
			return undefined;
		}
		let asset: Fetched;
		try {
			asset = await fetchCapped(target, ASSET_BYTE_CAP);
		} catch (caught) {
			notes.push({
				url: target,
				text: `fetch failed, skipped, ${target} (${reason(caught)})`,
			});
			return undefined;
		}
		if (asset.bytes.byteLength >= ASSET_BYTE_CAP) {
			notes.push({
				url: target,
				text: `asset cap ${ASSET_BYTE_CAP} bytes reached, skipped, ${target}`,
			});
			return undefined;
		}
		if (total.bytes + asset.bytes.byteLength > TOTAL_BYTE_CAP) {
			notes.push({
				url: target,
				text: `total cap ${TOTAL_BYTE_CAP} bytes reached, skipped, ${target}`,
			});
			return undefined;
		}
		const type = asset.contentType.toLowerCase();
		const kind =
			type.includes("css") || target.toLowerCase().endsWith(".css")
				? "css"
				: type.includes("text/html") || type.includes("application/xhtml+xml")
					? "html"
					: undefined;
		const original = kind === undefined ? undefined : decoder.decode(asset.bytes);
		let written = asset.bytes;
		if (kind !== undefined && original !== undefined) {
			text.set(target, original);
			written = encoder.encode(
				kind === "css" ? rewriteCss(original, origin) : rewriteHtml(original, origin),
			);
		}
		try {
			files.push(await write(root, `${SITE_DIR}/${relative}`, written));
		} catch (caught) {
			// One path cannot take the whole bundle down: report it by name and carry on.
			notes.push({
				url: target,
				text: `could not write ${relative}, skipped, ${target} (${reason(caught)})`,
			});
			return undefined;
		}
		total.bytes += written.byteLength;
		total.assets++;
		return kind === undefined ? undefined : { target, kind };
	};
}
