/**
 * One asset of an offline bundle: fetch it under the three caps, place it by the spelling that
 * referenced it, rewrite it when it is a document or a stylesheet, and say whether its own
 * references need a second pass.
 *
 * A root-absolute reference is written at the bridge root, `public/<path>`, so both a static
 * `src="/x/y.js"` and a runtime `fetch("/x/y.js")` resolve. A relative one is written beside the
 * document naming it under `public/site/`. A path that would overwrite one of the scaffold's own
 * files (`public/index.html`, `public/app.js`) is refused and named in the notes.
 *
 * Split from `wrap-bundle.ts` at the line cap and on the seam the two files already share: this half
 * is the per-asset policy (caps, skips, rewriting) and that half is the page, the queue and the
 * refusal when nothing was bundled. The counters are the caller's, handed in, so the caps remain one
 * count across both halves rather than a second tally that can disagree.
 */

import { templateAssets } from "./scaffold.ts";
import {
	ASSET_BYTE_CAP,
	ASSET_COUNT_CAP,
	type BundleNote,
	type Fetched,
	fetchCapped,
	reason,
	sameOrigin,
	TOTAL_BYTE_CAP,
	write,
} from "./wrap-bundle-fetch.ts";
import { bundlePathFor, type Ref } from "./wrap-paths.ts";
import { rewriteCss, rewriteHtml } from "./wrap-rewrite.ts";

export const decoder = new TextDecoder();
export const encoder = new TextEncoder();

/** One asset whose own references are worth a second pass, and the kind that says how to read it. */
export type Deferred = { url: string; bundle: string; kind: "css" | "html" };

/**
 * The paths under `public/` the scaffold writes itself, so a bundle asset may never take one.
 * Read from the wrap template rather than kept as a list here: a second copy of the chrome's
 * file names would drift the first time a template file is renamed.
 */
export async function scaffoldPaths(): Promise<Set<string>> {
	const found = await templateAssets("wrap").catch(() => undefined);
	const prefix = "public/";
	return new Set(
		(found?.assets ?? [])
			.map((asset) => asset.relative)
			.filter((relative) => relative.startsWith(prefix))
			.map((relative) => relative.slice(prefix.length)),
	);
}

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
	/** Source text of every CSS and HTML asset, keyed by its bundle path. */
	text: Map<string, string>;
	/** Bundle paths already taken, so a second reference to one file fetches it once. */
	seen: Set<string>;
	/** The scaffold's own files under `public/`, which no bundle path may overwrite. */
	reserved: Set<string>;
	/** Total bytes this bundle may take. `--site` raises it; a single page keeps the default. */
	byteCap?: number;
}

/** One reference, every cap applied, every skip named. `parentBundle` places a relative one. */
export function assetTaker(ctx: AssetContext) {
	const { root, pageUrl, origin, notes, files, total, text, seen, reserved } =
		ctx;
	const byteCap = ctx.byteCap ?? TOTAL_BYTE_CAP;
	return async (
		ref: Ref,
		parentBundle: string,
	): Promise<Deferred | undefined> => {
		const { url: target } = ref;
		if (!sameOrigin(target, pageUrl)) {
			notes.push({
				url: target,
				text: `cross-origin, not bundled, ${target}`,
			});
			return undefined;
		}
		const bundle = bundlePathFor(ref, parentBundle);
		if (bundle === undefined) {
			notes.push({
				url: target,
				text: `path cannot be placed, skipped, ${target}`,
			});
			return undefined;
		}
		if (reserved.has(bundle)) {
			notes.push({
				url: target,
				text: `collides with the scaffold's own ${bundle}, skipped, ${target}`,
			});
			return undefined;
		}
		if (seen.has(bundle)) return undefined;
		seen.add(bundle);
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
		if (total.bytes + asset.bytes.byteLength > byteCap) {
			notes.push({
				url: target,
				text: `total cap ${byteCap} bytes reached, skipped, ${target}`,
			});
			return undefined;
		}
		const type = asset.contentType.toLowerCase();
		const kind =
			type.includes("css") || target.toLowerCase().endsWith(".css")
				? "css"
				: type.includes("text/html") ||
						type.includes("application/xhtml+xml")
					? "html"
					: undefined;
		const original =
			kind === undefined ? undefined : decoder.decode(asset.bytes);
		let written = asset.bytes;
		if (kind !== undefined && original !== undefined) {
			text.set(bundle, original);
			written = encoder.encode(
				kind === "css"
					? rewriteCss(original, origin)
					: rewriteHtml(original, origin),
			);
		}
		try {
			files.push(await write(root, `public/${bundle}`, written));
		} catch (caught) {
			// One path cannot take the whole bundle down: report it by name and carry on.
			notes.push({
				url: target,
				text: `could not write ${bundle}, skipped, ${target} (${reason(caught)})`,
			});
			return undefined;
		}
		total.bytes += written.byteLength;
		total.assets++;
		return kind === undefined ? undefined : { url: target, bundle, kind };
	};
}
