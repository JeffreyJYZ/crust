/**
 * The one page read `crust wrap` does, at scaffold time: the `<title>` and the icon. It is deliberately
 * small and deliberately forgiving — a failed fetch is a scaffold that still works, with the host as
 * the name and no icon, never a command that refuses to write anything.
 *
 * Two limits, both because this runs on someone's machine before they have asked for a build: a
 * timeout, so a hanging server cannot hold the command open, and a byte cap, so a page that streams
 * forever cannot fill the disk or the memory. The cap is on the bytes read, not on the response
 * length header, because a header is a claim the server makes rather than a fact.
 */

/** A page read longer than this is abandoned and the scaffold carries on without it. */
export const FETCH_TIMEOUT_MS = 4_000;

/** Bytes of a page to read. A `<title>` and a `<link rel=icon>` live in the head. */
export const PAGE_BYTE_CAP = 256 * 1024;

/** Bytes of an icon to keep. Anything larger is a different kind of asset. */
export const ICON_BYTE_CAP = 2 * 1024 * 1024;

export interface PageMetadata {
	/** The document title, trimmed; undefined when the page has none. */
	title?: string;
	/** The icon URL, absolute; undefined when the page names none. */
	iconUrl?: string;
}

export interface PageRead {
	metadata: PageMetadata;
	/** The final URL after redirects, so a relative icon resolves against it. */
	finalUrl: string;
	/** A note for the user when the read was skipped or partial. */
	skipped?: string;
}

/** Read at most `cap` bytes of a body, then stop. */
export async function readCapped(
	body: ReadableStream<Uint8Array> | null,
	cap: number,
): Promise<Uint8Array> {
	if (!body) return new Uint8Array();
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (total < cap) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value) continue;
			const room = cap - total;
			chunks.push(value.byteLength > room ? value.subarray(0, room) : value);
			total += Math.min(value.byteLength, room);
		}
	} finally {
		// Cancelling is what actually closes the socket; leaving the reader open holds the
		// connection and, on a keep-alive pool, the process.
		await reader.cancel().catch(() => {});
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const chunk of chunks) {
		out.set(chunk, at);
		at += chunk.byteLength;
	}
	return out;
}

/** The first `<title>` body, with tags and entities a title never needs removed. */
function titleOf(html: string): string | undefined {
	const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
	if (!match?.[1]) return undefined;
	const text = match[1]
		.replace(/<[^>]*>/g, "")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/\s+/g, " ")
		.trim();
	return text.length > 0 ? text : undefined;
}

/**
 * The icon a page names: the first `link` whose `rel` token list contains `icon`, falling back to
 * `/favicon.ico` at the page's own origin. `rel` is a token list, so `shortcut icon` and
 * `icon shortcut` both count — matching the whole attribute would miss the first.
 */
function iconOf(html: string, pageUrl: string): string | undefined {
	for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
		const rel = /\brel\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
		const tokens = (rel?.[2] ?? rel?.[3] ?? rel?.[4] ?? "").toLowerCase().split(/\s+/);
		if (!tokens.includes("icon")) continue;
		const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
		const raw = (href?.[2] ?? href?.[3] ?? href?.[4] ?? "").trim();
		if (raw.length === 0) continue;
		try {
			const resolved = new URL(raw, pageUrl).toString();
			// A `data:` icon is already inline and cannot be fetched as a file; the
			// origin's own /favicon.ico is the only other source worth trying.
			if (resolved.startsWith("http://") || resolved.startsWith("https://")) return resolved;
		} catch {
			// A malformed href is the page's problem, not a reason to abandon the icon.
		}
	}
	try {
		return new URL("/favicon.ico", pageUrl).toString();
	} catch {
		return undefined;
	}
}

/**
 * Fetch a page once and read its title and icon. Never throws: every failure is a `skipped` note and
 * whatever metadata was recovered, so the scaffold always writes an app.
 */
export async function readPage(url: string): Promise<PageRead> {
	const empty: PageRead = { metadata: {}, finalUrl: url };
	try {
		const response = await fetch(url, {
			redirect: "follow",
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			headers: { "user-agent": "crust-wrap/1" },
		});
		if (!response.ok) {
			return {
				...empty,
				skipped: `page read skipped — ${response.status} ${response.statusText}`.trim(),
			};
		}
		const finalUrl = response.url.length > 0 ? response.url : url;
		const bytes = await readCapped(response.body, PAGE_BYTE_CAP);
		const html = new TextDecoder("utf-8").decode(bytes);
		return {
			metadata: { title: titleOf(html), iconUrl: iconOf(html, finalUrl) },
			finalUrl,
		};
	} catch (caught) {
		const reason = caught instanceof Error ? caught.message : String(caught);
		return { ...empty, skipped: `page read skipped — ${reason}` };
	}
}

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
		const bytes = await readCapped(response.body, ICON_BYTE_CAP);
		if (bytes.byteLength === 0)
			return { bytes: undefined, note: `icon skipped — empty response for ${url}` };
		return { bytes };
	} catch (caught) {
		const reason = caught instanceof Error ? caught.message : String(caught);
		return { bytes: undefined, note: `icon skipped — ${reason}` };
	}
}

/**
 * A PNG's pixel size from its IHDR chunk, or undefined when the bytes are not a PNG.
 *
 * This is the same read `packaging/icon.ts` does, and it matters here because
 * `pngToIcns` refuses a source below 1024x1024: writing `app.icon` for a 32px favicon
 * would produce a scaffold that fails `crust build` until the author edits the config,
 * which is exactly the hand edit `crust wrap` exists to avoid.
 */
export function pngDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
	const signature = [137, 80, 78, 71, 13, 10, 26, 10];
	if (bytes.byteLength < 24) return undefined;
	if (signature.some((byte, index) => bytes[index] !== byte)) return undefined;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { width: view.getUint32(16), height: view.getUint32(20) };
}
