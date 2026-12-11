/**
 * Where a reference lands in an offline bundle, and what each placement is called.
 *
 * Kept apart from `wrap-refs.ts` on the seam the two already have: that file extracts references
 * from a document and this one decides where each lands, so both are testable without a network.
 * A root-absolute reference is mirrored at the bridge root, because a runtime `fetch("/x/y.js")`
 * asks there and no static rewrite can reach a path computed in JavaScript. A relative reference
 * lands beside the document naming it, which is where it resolves once that document is served.
 */

import { SITE_DIR } from "./wrap-bundle-fetch.ts";

/** The bundle directory without its `public/` prefix: what an entry document is relative to. */
export const SITE_BUNDLE = SITE_DIR.replace(/^public\//, "");

/**
 * How a reference names its target. `root` is the origin's own root, written `/x/y.js` or as the
 * same origin absolutely, and it is mirrored at the bridge root. `relative` (`./logo.svg`,
 * `img/a.png`) is placed beside the document naming it.
 */
export type RefKind = "root" | "relative";

/** One URL a document names, with the placement its own spelling earns it. */
export interface Ref {
	/** The absolute source URL, which is what gets fetched. */
	url: string;
	kind: RefKind;
	/** The reference as written, trimmed: a relative one is joined to the parent's bundle dir. */
	path: string;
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
	const parts = key
		.split("/")
		.filter((part) => part.length > 0 && part !== ".");
	if (parts.some((part) => part === "..")) return undefined;
	if (parts.length === 0) return undefined;
	const last = parts[parts.length - 1] ?? "";
	// A trailing slash or a final segment with no extension names a directory on the host, so it is
	// written as that directory's index. Mirroring it at the bare path writes a file where the entry
	// page already created a directory, which fails `EISDIR` on exactly this kind of URL.
	if (key.endsWith("/") || !last.includes("."))
		return `${parts.join("/")}/index.html`;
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
	const parts = key
		.split("/")
		.filter((part) => part.length > 0 && part !== ".");
	if (parts.length === 0) return "index.html";
	const last = parts[parts.length - 1] ?? "";
	// A trailing slash, or a final segment with no extension, is a directory.
	if (key.endsWith("/") || !last.includes("."))
		return `${parts.join("/")}/index.html`;
	return parts.join("/");
}

/**
 * The path one reference lands at, relative to `public/`.
 *
 * A root reference is written at the path its URL names, so the bridge answers the same path a
 * script asks for at runtime. A relative one is joined to the bundle directory of the document
 * naming it, which is where it resolves once that document is served.
 *
 * Undefined when the reference cannot be placed safely: a path that escapes the document's own
 * bundle directory, a traversal segment, or a query-only value that names the document itself.
 */
export function bundlePathFor(
	ref: Ref,
	parentBundle: string,
): string | undefined {
	if (ref.kind === "root") {
		try {
			return mirrorPath(new URL(ref.url).pathname);
		} catch {
			return undefined;
		}
	}
	const rest = ref.path.split(/[?#]/)[0] ?? "";
	if (rest.length === 0) return undefined;
	const dir = parentBundle.slice(0, parentBundle.lastIndexOf("/") + 1);
	let joined: string;
	try {
		joined = new URL(rest, `https://bundle.invalid/${dir}`).pathname;
	} catch {
		return undefined;
	}
	const mirrored = mirrorPath(joined);
	if (mirrored === undefined) return undefined;
	// A document under the site directory resolves its relative references there at runtime, so a
	// path that leaves that prefix is a file the served document never asks for.
	if (
		parentBundle.startsWith(`${SITE_BUNDLE}/`) &&
		!mirrored.startsWith(`${SITE_BUNDLE}/`)
	) {
		return undefined;
	}
	return mirrored;
}
