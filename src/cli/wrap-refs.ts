/**
 * The reference extraction and path mirroring `crust wrap --offline` needs, kept apart from the
 * fetch loop so both are testable without a network.
 *
 * Extraction is separate from rewriting: this file only says which URLs a document names, and
 * `wrap-rewrite.ts` is what moves a same-origin one under the bundle prefix. A document's own
 * relative references keep their depth because the page itself is written at its original path.
 */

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
	const pattern = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
	const found = pattern.exec(tag);
	return (found?.[2] ?? found?.[3] ?? found?.[4] ?? "").trim() || undefined;
}

/** Every tag body in the document. */
function tags(html: string): string[] {
	return html.match(/<[a-z][^>]*>/gi) ?? [];
}

/** Add one resolved candidate, when it resolved to something fetchable. */
function add(found: Set<string>, raw: string, base: string): void {
	const resolved = absolute(raw, base);
	if (resolved !== undefined) found.add(resolved);
}

/**
 * Every URL a document names, resolved absolute against the page's own final URL.
 *
 * The rewriter moves all of these under `/site`, so the bundler has to fetch all of them: a
 * rewritten `href` that nobody fetched is a link to a file that does not exist. That covers a
 * `srcset` candidate list, which is read as its URLs with the density and width descriptors left on
 * the candidate, and a `style` attribute's `url(...)` targets.
 */
export function refsInHtml(html: string, pageUrl: string): string[] {
	const found = new Set<string>();
	for (const tag of tags(html)) {
		const name = /^<\s*([a-z0-9]+)/i.exec(tag)?.[1]?.toLowerCase();
		if (name === undefined) continue;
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
		if (style !== undefined) for (const target of refsInCss(style, pageUrl)) found.add(target);
		for (const match of tag.matchAll(/\bdata-[\w-]+\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
			const value = match[2] ?? match[3] ?? "";
			if (value.trim().length === 0) continue;
			add(found, value, pageUrl);
		}
	}
	for (const match of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
		for (const target of refsInCss(match[1] ?? "", pageUrl)) found.add(target);
	}
	return [...found];
}

/** `url(...)` targets inside a stylesheet, resolved against the stylesheet's own URL. */
export function refsInCss(css: string, cssUrl: string): string[] {
	const found = new Set<string>();
	for (const match of css.matchAll(/url\(\s*("([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi)) {
		const raw = (match[2] ?? match[3] ?? match[4] ?? "").trim();
		if (raw.length === 0) continue;
		add(found, raw, cssUrl);
	}
	return [...found];
}

/** An absolute http(s) URL, or undefined for a scheme, a malformed value or a fragment. */
export function absolute(raw: string, base: string): string | undefined {
	const trimmed = raw.trim();
	if (trimmed.length === 0 || trimmed.startsWith("#")) return undefined;
	try {
		const resolved = new URL(trimmed, base);
		if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return undefined;
		return resolved.toString();
	} catch {
		return undefined;
	}
}

/**
 * The bundle path a URL path mirrors to, or undefined when the path cannot be mirrored safely.
 *
 * A segment of `..`, a NUL or a backslash is refused rather than normalised: `%2e%2e%5c` decodes
 * after the URL parser has run, so a lexical test on the raw path would let it through.
 */
export function mirrorPath(pathname: string): string | undefined {
	let key: string;
	try {
		key = decodeURIComponent(pathname);
	} catch {
		return undefined;
	}
	if (key.includes("\0") || key.includes("\\")) return undefined;
	const parts = key.split("/").filter((part) => part.length > 0 && part !== ".");
	if (parts.some((part) => part === "..")) return undefined;
	if (parts.length === 0) return undefined;
	const last = parts[parts.length - 1] ?? "";
	// A trailing slash or a final segment with no extension names a directory on the host, so it is
	// written as that directory's index. Mirroring it at the bare path writes a file where the entry
	// page already created a directory, which fails `EISDIR` on exactly this kind of URL.
	if (key.endsWith("/") || !last.includes(".")) return `${parts.join("/")}/index.html`;
	return parts.join("/");
}

/**
 * Where the page itself is written: its own path, with `index.html` for a path that names none.
 *
 * Serving the page at its original path is what keeps *relative* references resolving with no
 * rewriting: a page at `/news` whose relative refs became `/news/x` still resolves them against
 * `/news/index.html`, at the same depth it had before.
 */
export function pageBundlePath(pathname: string): string {
	let key: string;
	try {
		key = decodeURIComponent(pathname);
	} catch {
		key = pathname;
	}
	const parts = key.split("/").filter((part) => part.length > 0 && part !== ".");
	if (parts.length === 0) return "index.html";
	const last = parts[parts.length - 1] ?? "";
	// A trailing slash, or a final segment with no extension, is a directory.
	if (key.endsWith("/") || !last.includes(".")) return `${parts.join("/")}/index.html`;
	return parts.join("/");
}
