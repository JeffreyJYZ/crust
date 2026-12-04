/**
 * The one page read `crust wrap` does, at scaffold time: the `<title>` and the icon. It is deliberately
 * small and deliberately forgiving — a failed fetch is a scaffold that still works, with the host as
 * the name and no icon, never a command that refuses to write anything.
 *
 * Two limits, both because this runs on someone's machine before they have asked for a build: a
 * timeout, so a hanging server cannot hold the command open, and a byte cap, so a page that streams
 * forever cannot fill the disk or the memory. The cap is on the bytes read, not on the response
 * length header, because a header is a claim the server makes rather than a fact.
 *
 * The cap is for the metadata read only, and `readCapped` says when it bit: a caller that keeps the
 * bytes (`crust wrap --offline`) must refuse rather than write half a document, which renders wrong
 * with nothing to explain it.
 */

/** A page read longer than this is abandoned and the scaffold carries on without it. */
export const FETCH_TIMEOUT_MS = 4_000;

/** Bytes of a page the metadata read needs. A `<title>` and a `<link rel=icon>` live in the head. */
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
	/** The bytes read, capped at `cap`; set only when the caller asked to keep them. */
	bytes?: Uint8Array;
	/** The response content type, with `bytes`. */
	contentType?: string;
	/** True when the body was longer than `cap`, so `bytes` is half a document. */
	truncated?: boolean;
}

/**
 * Read at most `cap` bytes of a body, then stop. `truncated` is true when the loop stopped because
 * the cap was reached rather than because the body ended, which is the difference between a document
 * and the first `cap` bytes of one.
 */
export async function readCapped(
	body: ReadableStream<Uint8Array> | null,
	cap: number,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
	if (!body) return { bytes: new Uint8Array(), truncated: false };
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	// Stays false only when the body itself ended. A body exactly at the cap therefore reads as
	// truncated, which is the safe direction: it is the cap that stopped the read, not the body.
	let ended = false;
	try {
		while (total < cap) {
			const step = await reader.read();
			if (step.done) {
				ended = true;
				break;
			}
			if (!step.value) continue;
			const room = cap - total;
			chunks.push(step.value.byteLength > room ? step.value.subarray(0, room) : step.value);
			total += Math.min(step.value.byteLength, room);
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
	return { bytes: out, truncated: !ended };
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
 *
 * `cap` is the metadata cap by default. A caller that keeps the bytes for a bundle passes that
 * bundle's own, larger cap and gets `bytes`, `contentType` and `truncated` back, so one GET serves
 * both the title and the bundle.
 */
export async function readPage(url: string, cap: number = PAGE_BYTE_CAP): Promise<PageRead> {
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
		const contentType = response.headers.get("content-type") ?? "";
		const read = await readCapped(response.body, cap);
		const html = new TextDecoder("utf-8").decode(read.bytes);
		const skipped =
			read.truncated && cap === PAGE_BYTE_CAP
				? `page read stopped at the ${PAGE_BYTE_CAP} byte cap — the title may be missing`
				: undefined;
		return {
			metadata: { title: titleOf(html), iconUrl: iconOf(html, finalUrl) },
			finalUrl,
			skipped,
			bytes: read.bytes,
			contentType,
			truncated: read.truncated,
		};
	} catch (caught) {
		const reason = caught instanceof Error ? caught.message : String(caught);
		return { ...empty, skipped: `page read skipped — ${reason}` };
	}
}
