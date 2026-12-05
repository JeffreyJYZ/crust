/**
 * Rewriting root-absolute and same-origin references so a bundled document resolves inside its
 * bundle prefix (`/site/...`) instead of against the bridge root.
 *
 * The bundler writes every asset under `public/site/` but leaves the document's URLs alone, so a
 * page asking for `/_assets/x.css` hits the bridge root where nothing answers. This pass rewrites
 * those references at bundle time, before the bytes reach disk.
 */

const PREFIX = "/site";

/** The origin's host, or undefined when the value is not a URL. */
function hostOf(origin: string): string {
	try {
		return new URL(origin).host;
	} catch {
		return "";
	}
}

/** Prefix a path, never double-prefixing one that already carries it. */
function prefixed(path: string): string {
	if (path === PREFIX || path.startsWith(`${PREFIX}/`)) return path;
	if (path === "/") return `${PREFIX}/`;
	return `${PREFIX}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Rewrite one URL value against the wrapped origin. Cross-origin and protocol-relative-other stay. */
export function rewriteUrl(raw: string, base: string, origin: string): string {
	const trimmed = raw.trim();
	if (trimmed.length === 0) return raw;
	const originHost = hostOf(origin);

	// Protocol-relative: same host counts as same-origin, anything else is cross-origin.
	const protoRel = /^\/\/([^/\s?#]+)(\/.*)?$/.exec(trimmed);
	if (protoRel) {
		const host = protoRel[1] ?? "";
		if (host === originHost) {
			const rest = protoRel[2] ?? "/";
			return prefixed(rest);
		}
		return raw;
	}

	// Absolute http(s).
	if (/^https?:\/\//i.test(trimmed)) {
		try {
			const parsed = new URL(trimmed);
			if (parsed.origin === origin) {
				return prefixed(parsed.pathname + parsed.search + parsed.hash);
			}
		} catch {
			// fall through, leave untouched
		}
		return raw;
	}

	// Root-absolute.
	if (trimmed.startsWith("/")) {
		return prefixed(trimmed);
	}

	// Relative or other: leave alone.
	return raw;
}

/** Rewrite `url(...)` targets inside a CSS text. */
export function rewriteCss(css: string, base: string, origin: string): string {
	return css.replace(
		/url\(\s*("([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi,
		(match, _quoted, double, single, bare) => {
			const raw = (double ?? single ?? bare ?? "").trim();
			if (raw.length === 0) return match;
			const quote = double !== undefined ? '"' : single !== undefined ? "'" : "";
			const next = rewriteUrl(raw, base, origin);
			return `url(${quote}${next}${quote})`;
		},
	);
}

/** Rewrite one srcset candidate list. */
function rewriteSrcset(value: string, base: string, origin: string): string {
	return value
		.split(",")
		.map((part) => {
			const trimmed = part.trim();
			if (trimmed.length === 0) return part;
			const match = /^(\S+)(.*)$/.exec(trimmed);
			if (match === null) return part;
			const url = match[1] ?? "";
			const rest = match[2] ?? "";
			return `${rewriteUrl(url, base, origin)}${rest}`;
		})
		.join(",");
}

/** Rewrite every URL-bearing attribute inside one tag string. */
function rewriteTag(tag: string, base: string, origin: string): string {
	// Rewrite attribute values.
	let out = tag.replace(
		/\b([a-zA-Z][\w-]*)\s*=\s*("([^"]*)"|'([^']*)')/g,
		(match, name: string, _quoted: string, double: string | undefined, single: string | undefined) => {
			const attr = name.toLowerCase();
			const value = double ?? single ?? "";
			const quote = double !== undefined ? '"' : "'";
			let next = value;
			if (attr === "srcset") {
				next = rewriteSrcset(value, base, origin);
			} else if (attr === "style") {
				next = rewriteCss(value, base, origin);
			} else if (
				attr === "href" ||
				attr === "src" ||
				attr === "poster" ||
				attr === "action" ||
				attr === "formaction" ||
				attr.startsWith("data-")
			) {
				next = rewriteUrl(value, base, origin);
			}
			return `${name}=${quote}${next}${quote}`;
		},
	);
	// Rewrite <style>...</style> bodies are handled at document level, not here.
	return out;
}

/** Rewrite a whole HTML document. */
export function rewriteHtml(html: string, base: string, origin: string): string {
	let out = html.replace(/<[a-z][^>]*>/gi, (tag) => rewriteTag(tag, base, origin));
	// Rewrite inline style blocks.
	out = out.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (match, body: string) => {
		return match.replace(body, rewriteCss(body, base, origin));
	});
	return out;
}