/**
 * Rewriting root-absolute and same-origin references so a bundled document resolves inside its
 * bundle prefix (`/site/...`) instead of against the bridge root.
 *
 * The bundler writes every asset under `public/site/` at the path its URL names, and the surface
 * loads `/site/index.html`, so a page asking for `/_assets/x.css` would hit the bridge root where
 * nothing answers. This pass rewrites those references at bundle time, before the bytes reach disk.
 * Cross-origin references and relative ones are left exactly as they were: a relative ref already
 * resolves against the document's own path, and a foreign URL is not yours to move.
 */

const PREFIX = "/site";

/** The origin's host, or an empty string when the value is not a URL. */
function hostOf(origin: string): string {
	try {
		return new URL(origin).host;
	} catch {
		return "";
	}
}

/** Prefix a path, never double-prefixing one that already carries the prefix. */
function prefixed(path: string): string {
	if (path === PREFIX || path.startsWith(`${PREFIX}/`)) return path;
	if (path === "/") return `${PREFIX}/`;
	return `${PREFIX}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Rewrite one URL value against the wrapped origin. Cross-origin values are left untouched. */
export function rewriteUrl(raw: string, origin: string): string {
	const trimmed = raw.trim();
	if (trimmed.length === 0) return raw;
	const originHost = hostOf(origin);

	// Protocol-relative: same host counts as same-origin, anything else is cross-origin.
	const protoRel = /^\/\/([^/\s?#]+)(\/.*)?$/.exec(trimmed);
	if (protoRel) {
		const host = protoRel[1] ?? "";
		if (host !== originHost) return raw;
		return prefixed(protoRel[2] ?? "/");
	}

	// Absolute http(s): only the wrapped origin's own URLs move under the prefix.
	if (/^https?:\/\//i.test(trimmed)) {
		try {
			const parsed = new URL(trimmed);
			if (parsed.origin === origin)
				return prefixed(parsed.pathname + parsed.search + parsed.hash);
		} catch {
			// A string that looks like a URL but is not one keeps its bytes.
		}
		return raw;
	}

	// Root-absolute.
	if (trimmed.startsWith("/")) return prefixed(trimmed);

	// Relative, `#fragment`, `data:`, `mailto:` and everything else: untouched.
	return raw;
}

/** One `url(...)` target, as the text between the parentheses with its quoting removed. */
const CSS_URL = /url\(\s*("([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi;

/** Rewrite `url(...)` targets inside a CSS text. */
export function rewriteCss(css: string, origin: string): string {
	return css.replace(CSS_URL, (match, _quoted, double, single, bare) => {
		const raw = (double ?? single ?? bare ?? "").trim();
		if (raw.length === 0) return match;
		const quote = double !== undefined ? '"' : single !== undefined ? "'" : "";
		return `url(${quote}${rewriteUrl(raw, origin)}${quote})`;
	});
}

/**
 * Rewrite one `srcset` candidate list. A `data:` candidate carries a comma of its own, so a value
 * holding one is left whole rather than split into candidates that never existed.
 */
function rewriteSrcset(value: string, origin: string): string {
	if (/data:/i.test(value)) return value;
	const parts = value.split(",");
	return parts
		.map((part) => {
			// The leading whitespace is part of the list's shape, so it is carried through.
			const lead = /^\s*/.exec(part)?.[0] ?? "";
			const body = part.slice(lead.length);
			const match = /^(\S+)([\s\S]*)$/.exec(body);
			if (match === null) return part;
			return `${lead}${rewriteUrl(match[1] ?? "", origin)}${match[2] ?? ""}`;
		})
		.join(",");
}

/** Attributes that name a URL the bundle mirrors or the page fetches next. */
const URL_ATTRS = new Set(["href", "src", "poster", "action", "formaction", "cite"]);

/** Rewrite every URL-bearing attribute inside one tag string. */
function rewriteTag(tag: string, origin: string): string {
	return tag.replace(
		/\b([a-zA-Z][\w-]*)\s*=\s*("([^"]*)"|'([^']*)')/g,
		(match, name: string, _quoted, double, single) => {
			const attr = name.toLowerCase();
			const value = double ?? single ?? "";
			const quote = double !== undefined ? '"' : "'";
			let next = value;
			if (attr === "srcset") next = rewriteSrcset(value, origin);
			else if (attr === "style") next = rewriteCss(value, origin);
			else if (URL_ATTRS.has(attr) || attr.startsWith("data-"))
				next = rewriteUrl(value, origin);
			return `${name}=${quote}${next}${quote}`;
		},
	);
}

/** Rewrite a whole HTML document: every tag's URL attributes, then each inline `<style>` body. */
export function rewriteHtml(html: string, origin: string): string {
	const tags = html.replace(/<[a-z][^>]*>/gi, (tag) => rewriteTag(tag, origin));
	return tags.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (match, body: string) =>
		body.length === 0 ? match : match.replace(body, () => rewriteCss(body, origin)),
	);
}
