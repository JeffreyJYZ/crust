/**
 * The document and asset half of the bridge: the bytes a page is made of.
 *
 * Assets are served without a token because they carry no credential and the page requests them with
 * bare `<script src>` URLs. The document is not in that class: `handler.ts` demands `?token=` before
 * it is served, and this module therefore never writes the token into the HTML, the page reads it
 * back out of its own `location.search`.
 */

import { resolve } from "node:path";
import { CrustError } from "../errors";
import { canonical, contains } from "../../plugins/fs-scope-path.ts";
import type { StartBridgeOptions } from "./types.ts";

/** Read an embedded or on-disk asset as text, or `null` when it does not exist. */
export async function assetText(
	pathname: string,
	options: StartBridgeOptions,
): Promise<string | null> {
	const body = await assetBody(pathname, options);
	return body === null ? null : bodyText(body);
}

/** The text of an asset body: strings stay untouched, everything else is decoded once. */
export async function bodyText(body: string | Uint8Array | ArrayBuffer | Blob): Promise<string> {
	if (typeof body === "string") return body;
	if (body instanceof Blob) return body.text();
	return new TextDecoder().decode(body);
}

/**
 * The canonical asset root, per bridge. Resolving it is a realpath of a path that cannot change
 * while the bridge runs, and every asset request used to pay it again.
 */
const canonicalRoots = new WeakMap<StartBridgeOptions, Promise<string>>();

function canonicalRoot(options: StartBridgeOptions): Promise<string> {
	const root = options.root;
	if (root === undefined) return Promise.resolve("");
	let cached = canonicalRoots.get(options);
	if (cached === undefined) {
		cached = canonical(resolve(root));
		canonicalRoots.set(options, cached);
	}
	return cached;
}

/** Read an embedded or on-disk asset, or `null` when it does not exist. */
export async function assetBody(
	pathname: string,
	options: StartBridgeOptions,
): Promise<string | Uint8Array | ArrayBuffer | Blob | null> {
	let key: string;
	try {
		key = decodeURIComponent(pathname);
	} catch {
		// A malformed escape is the caller's bad path, not a handler failure: without this the
		// URIError reaches the top-level catch and answers 500.
		throw new CrustError("bad-request", `bad percent escape in asset path: ${pathname}`);
	}
	// Both separators, because `join` on Windows treats `\` as one: a `%5c` segment decodes
	// after the URL parser has run, so splitting on `/` alone lets `..\..\secret` through.
	if (key.includes("\0") || key.split(/[\\/]/).some((part) => part === "..")) {
		throw new CrustError("bad-request", `bad asset path: ${pathname}`);
	}
	const relative = key.replace(/^\/+/, "");
	if (options.assets !== undefined) {
		for (const candidate of [key, `/${relative}`, relative]) {
			if (Object.hasOwn(options.assets, candidate)) return options.assets[candidate] ?? null;
		}
	}
	if (options.root !== undefined && relative.length > 0) {
		// Both sides are canonicalised: `Bun.file` follows symlinks, so a lexical prefix test
		// passes for `public/link -> /outside/secret` and then serves the outside file. A link
		// ancestor is resolved by `canonical` too, and a dangling link resolves through its target
		// even when the leaf does not exist.
		const root = await canonicalRoot(options);
		const file = await canonical(resolve(root, relative));
		if (!contains(root, file)) {
			throw new CrustError("bad-request", `asset path escapes the root: ${pathname}`);
		}
		const candidate = Bun.file(file);
		if (await candidate.exists()) return candidate;
	}
	return null;
}

/**
 * The document's body, resolved once: `indexHtml` when the bridge was given one, else the index
 * asset. The route uses this instead of an existence check followed by a second lookup, so one
 * request resolves the document exactly once.
 */
export async function documentBody(
	options: StartBridgeOptions,
): Promise<string | Uint8Array | ArrayBuffer | Blob | null> {
	if (options.indexHtml !== undefined) return options.indexHtml;
	return await assetBody("/index.html", options);
}

/**
 * Whether `pathname` sits inside a directory that already serves assets.
 *
 * The bridge falls back to the document for extensionless paths so a page's own
 * router can handle client-side routes. That fallback must never claim a path
 * that lives under a directory the app already ships files from: if `public/site/index.html`
 * is an asset, then `/site/<anything>` is asset territory and either resolves to a
 * file or answers 404. Letting it reach the document route surfaces the document's
 * token check as a confusing `401` for a page that was never bundled.
 *
 * The signal is derived cheaply from the asset set the handler already has: the
 * first path segment must name a directory that contains at least one asset.
 * No config key, no hardcoded directory name.
 */
export async function hasAssetUnderDirectory(
	pathname: string,
	options: StartBridgeOptions,
): Promise<boolean> {
	const segment = pathname.split("/").filter((part) => part.length > 0)[0];
	if (segment === undefined) return false;
	const prefix = `/${segment}/`;
	if (options.assets !== undefined) {
		return Object.keys(options.assets).some(
			(key) => key.startsWith(prefix) || key === `/${segment}`,
		);
	}
	if (options.root !== undefined) {
		const { statSync, readdirSync } = await import("node:fs");
		try {
			const dir = resolve(options.root, segment);
			const stat = statSync(dir);
			if (!stat.isDirectory()) return false;
			return readdirSync(dir).length > 0;
		} catch {
			return false;
		}
	}
	return false;
}

/**
 * Put `snippet` where the parser reaches it before any page script.
 *
 * `nonce` is the response's own value, and a snippet that carries it is the only inline script a
 * served document may run: `script-src` names that nonce and nothing else, so an injected `<script>`
 * without it is refused by the engine.
 */
export function injectBootstrap(html: string, snippet: string, nonce: string): string {
	const tag = `<script nonce="${nonce}">${snippet}</script>`;
	const headClose = /<\/head\s*>/i;
	if (headClose.test(html)) return html.replace(headClose, () => `${tag}</head>`);
	const bodyOpen = /<body[^>]*>/i;
	if (bodyOpen.test(html)) return html.replace(bodyOpen, (match) => `${match}${tag}`);
	return `${tag}${html}`;
}
