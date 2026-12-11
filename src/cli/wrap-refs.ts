/**
 * The reference extraction `crust wrap --offline` needs, kept apart from the fetch loop so it is
 * testable without a network. Extraction only: where each reference lands is `wrap-paths.ts`.
 */

import type { Ref, RefKind } from "./wrap-paths.ts";

/** Attributes that name one URL, by tag. `link` and `a` use `href`, the rest `src`. */
const TAG_URLS: Record<string, string> = {
	a: "href",
	area: "href",
	script: "src",
	img: "src",
	source: "src",
	video: "src",
	audio: "src",
	embed: "src",
	track: "src",
	frame: "src",
	iframe: "src",
	link: "href",
	form: "action",
};

/** One attribute value from a tag, with double, single and bare quoting all read. */
function attrOf(tag: string, name: string): string | undefined {
	const pattern = new RegExp(
		`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`,
		"i",
	);
	const found = pattern.exec(tag);
	return (found?.[2] ?? found?.[3] ?? found?.[4] ?? "").trim() || undefined;
}

/** Every tag body in the document. */
function tags(html: string): string[] {
	return html.match(/<[a-z][^>]*>/gi) ?? [];
}

/** Where a value's own spelling names its target, before any resolution against a base. */
function refKind(raw: string): RefKind {
	// A scheme or a protocol-relative pair both name an origin, and a same-origin one of those is
	// the root in another spelling. Everything else that starts with a slash is the root too.
	if (
		/^[a-z][a-z0-9+.-]*:/i.test(raw) ||
		raw.startsWith("//") ||
		raw.startsWith("/")
	) {
		return "root";
	}
	return "relative";
}

/** Add one resolved candidate, when it resolved to something fetchable. */
function add(found: Map<string, Ref>, raw: string, base: string): void {
	const trimmed = raw.trim();
	if (trimmed.length === 0 || trimmed.startsWith("#")) return;
	const url = absolute(trimmed, base);
	if (url === undefined) return;
	const kind = refKind(trimmed);
	const key = `${kind} ${url}`;
	if (found.has(key)) return;
	found.set(key, { url, kind, path: trimmed });
}

/** Fold one document's references into the set already collected. */
function merge(found: Map<string, Ref>, refs: readonly Ref[]): void {
	for (const ref of refs) found.set(`${ref.kind} ${ref.url}`, ref);
}

/** The `href` of every `<a>` and `<area>` in the document, resolved absolute and deduplicated. */
export function linksInHtml(html: string, pageUrl: string): string[] {
	const found = new Set<string>();
	for (const tag of tags(html)) {
		const name = /^<\s*([a-z0-9]+)/i.exec(tag)?.[1]?.toLowerCase();
		if (name !== "a" && name !== "area") continue;
		const raw = attrOf(tag, "href");
		if (raw === undefined) continue;
		const url = absolute(raw, pageUrl);
		if (url !== undefined) found.add(new URL(url).toString().replace(/#.*$/, ""));
	}
	return [...found];
}

/**
 * Every URL a document names, resolved absolute against the page's own final URL.
 *
 * Every one is also placed: a root-absolute reference is mirrored at the bridge root so a runtime
 * request for that path resolves, and a relative one is placed beside this document. A `srcset`
 * candidate list is read as its URLs with the density and width descriptors left on the candidate,
 * and a `style` attribute's `url(...)` targets are read too.
 *
 * `anchors` false leaves `<a>`/`<area>` out: `--site` crawls those as pages, and fetching a linked
 * page as an asset would both double the GET and place it a second time under a different path.
 */
export function refsInHtml(
	html: string,
	pageUrl: string,
	options: { anchors?: boolean } = {},
): Ref[] {
	const found = new Map<string, Ref>();
	const anchors = options.anchors !== false;
	for (const tag of tags(html)) {
		const name = /^<\s*([a-z0-9]+)/i.exec(tag)?.[1]?.toLowerCase();
		if (name === undefined) continue;
		if (!anchors && (name === "a" || name === "area")) continue;
		const attribute = TAG_URLS[name];
		if (attribute !== undefined) {
			const raw = attrOf(tag, attribute);
			if (raw !== undefined) add(found, raw, pageUrl);
		}
		const srcset = attrOf(tag, "srcset");
		if (srcset !== undefined) {
			for (const part of srcset.split(",")) {
				const candidate = part.trim().split(/\s+/)[0];
				if (candidate === undefined || candidate.length === 0) continue;
				add(found, candidate, pageUrl);
			}
		}
		for (const attr of ["poster", "action", "formaction", "cite"]) {
			const raw = attrOf(tag, attr);
			if (raw !== undefined) add(found, raw, pageUrl);
		}
		const style = attrOf(tag, "style");
		if (style !== undefined) merge(found, refsInCss(style, pageUrl));
		for (const match of tag.matchAll(
			/\bdata-[\w-]+\s*=\s*("([^"]*)"|'([^']*)')/gi,
		)) {
			const value = match[2] ?? match[3] ?? "";
			if (value.trim().length === 0) continue;
			add(found, value, pageUrl);
		}
	}
	for (const match of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
		merge(found, refsInCss(match[1] ?? "", pageUrl));
	}
	return [...found.values()];
}

/** `url(...)` targets inside a stylesheet, resolved against the stylesheet's own URL. */
export function refsInCss(css: string, cssUrl: string): Ref[] {
	const found = new Map<string, Ref>();
	for (const match of css.matchAll(
		/url\(\s*("([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi,
	)) {
		const raw = (match[2] ?? match[3] ?? match[4] ?? "").trim();
		if (raw.length === 0) continue;
		add(found, raw, cssUrl);
	}
	return [...found.values()];
}

/** An absolute http(s) URL, or undefined for a scheme, a malformed value or a fragment. */
export function absolute(raw: string, base: string): string | undefined {
	const trimmed = raw.trim();
	if (trimmed.length === 0 || trimmed.startsWith("#")) return undefined;
	try {
		const resolved = new URL(trimmed, base);
		if (resolved.protocol !== "http:" && resolved.protocol !== "https:")
			return undefined;
		return resolved.toString();
	} catch {
		return undefined;
	}
}
