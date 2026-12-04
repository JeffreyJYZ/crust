/**
 * The fetch-and-write half of the offline bundler: the caps, one capped fetch, and the file write.
 * Kept apart from `wrap-bundle.ts` so neither file passes the 200-line cap and the caps are readable
 * in one place rather than scattered through a loop.
 */

import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { FETCH_TIMEOUT_MS, readCapped } from "./wrap-page.ts";

/** Assets fetched before the rest are skipped. A page with more than this is not a page. */
export const ASSET_COUNT_CAP = 60;

/** Bytes of one asset to keep. Anything larger is a different kind of asset. */
export const ASSET_BYTE_CAP = 4 * 1024 * 1024;

/** Bytes of the whole bundle. The scaffold is a directory a user commits. */
export const TOTAL_BYTE_CAP = 32 * 1024 * 1024;

/**
 * Bytes of the entry document to keep. The metadata read's 256 KiB cap is for a `<title>`, not for
 * a document someone will load, so the bundle has its own — and a page past it is refused rather
 * than written as half a document.
 */
export const BUNDLE_PAGE_BYTE_CAP = 8 * 1024 * 1024;

/** Where the bundle lives inside the scaffold, relative to the project. */
export const SITE_DIR = "public/site";

/** One fetched response body, already known to be under the caps. */
export interface Fetched {
	bytes: Uint8Array;
	contentType: string;
	/** True when the body was longer than the cap, so `bytes` is not the whole thing. */
	truncated: boolean;
}

/** One thing the user must know about the bundle: a skip, a cap, or a cross-origin asset. */
export interface BundleNote {
	/** The URL the note is about, when it is about one. */
	url?: string;
	/** What happened, in the scaffold's own voice. */
	text: string;
}

/** What a successful bundle wrote. */
export interface BundleResult {
	/** Files written, relative to the project, in the order they were fetched. */
	files: string[];
	/** Every skip, cap and cross-origin report. Never empty on a successful bundle. */
	notes: BundleNote[];
	/** The bundled entry document, relative to the project. */
	entry: string;
	/** Bytes written in total. */
	bytes: number;
}

/** Fetch one URL under the byte cap. Throws on a non-ok response or a network failure. */
export async function fetchCapped(url: string, cap: number): Promise<Fetched> {
	const response = await fetch(url, {
		redirect: "follow",
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		headers: { "user-agent": "crust-wrap/1" },
	});
	if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim());
	const read = await readCapped(response.body, cap);
	return {
		bytes: read.bytes,
		contentType: response.headers.get("content-type") ?? "",
		truncated: read.truncated,
	};
}

/** The same-origin check: scheme, host and port all equal. */
export function sameOrigin(a: string, b: string): boolean {
	try {
		return new URL(a).origin === new URL(b).origin;
	} catch {
		return false;
	}
}

/** A content type is HTML when it says so, or when it is empty and the path looks like HTML. */
export function isHtml(contentType: string, url: string): boolean {
	const type = contentType.toLowerCase();
	if (type.includes("text/html") || type.includes("application/xhtml+xml")) return true;
	if (type.length > 0 && type.startsWith("text/")) return false;
	if (type.includes("json") || type.includes("javascript") || type.includes("xml")) return false;
	return new URL(url).pathname.toLowerCase().endsWith(".html");
}

/** Write one file, creating its directory. Returns the project-relative path. */
export async function write(root: string, relative: string, bytes: Uint8Array): Promise<string> {
	const out = join(root, relative);
	await mkdir(join(out, ".."), { recursive: true });
	await Bun.write(out, bytes);
	return relative;
}

/** The message a caught value becomes, without a stack. */
export function reason(caught: unknown): string {
	return caught instanceof Error ? caught.message : String(caught);
}
