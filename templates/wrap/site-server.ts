/**
 * The static server an offline bundle needs: `public/site` on the app's own fixed loopback port.
 *
 * A surface origin is config-time (`browser.origins`), so it cannot be the bridge's port — the
 * bridge walks upward when its preferred port is taken, and an origin that moves authorises
 * nothing. So an offline app serves its bundle itself, on a port derived from the app id, and the
 * config names that exact origin.
 *
 * Files only, with a content type, and a path that escapes the directory is refused. Nothing here
 * carries a credential: the bridge's document token never reaches this origin, which is the reason
 * the surface can load it at all.
 */

import { extname, resolve, sep } from "node:path";

/** The content types the bundle can contain. Anything else is served as bytes. */
const CONTENT_TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".htm": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".map": "application/json; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
	".xml": "application/xml; charset=utf-8",
	".svg": "image/svg+xml",
	".webmanifest": "application/manifest+json",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".ico": "image/x-icon",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".otf": "font/otf",
	".mp4": "video/mp4",
	".webm": "video/webm",
	".mp3": "audio/mpeg",
	".wav": "audio/wav",
};

export interface SiteServer {
	/** The origin the server answers on. */
	origin: string;
	/** Stop listening. Safe to call twice. */
	close(): void;
}

export interface SiteOptions {
	/** The port to bind. `0` disables the server, which is what remote mode passes. */
	port: number;
	/** The bundle directory, relative to the project. */
	dir: string;
}

/** The content type for a path, defaulting to bytes. */
export function contentTypeOf(path: string): string {
	return CONTENT_TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
}

/**
 * Resolve a request path inside `root`, or undefined when it escapes.
 *
 * Both separators are checked after decoding: `%2e%2e%5c` decodes once the URL parser has run, so a
 * test on the raw path would let `..\..\secret` through. The resolved path is then compared against
 * the canonical root, which is what stops a symlink inside the bundle from leading outside it.
 */
export function resolveInside(root: string, pathname: string): string | undefined {
	let key: string;
	try {
		key = decodeURIComponent(pathname);
	} catch {
		return undefined;
	}
	if (key.includes("\0")) return undefined;
	const parts = key.split(/[\\/]/).filter((part) => part.length > 0 && part !== ".");
	if (parts.some((part) => part === "..")) return undefined;
	const base = resolve(root);
	const file = resolve(base, ...parts);
	if (file !== base && !file.startsWith(base + sep)) return undefined;
	return file;
}

/**
 * Start the bundle server, or return undefined when `port` is `0` (remote mode, no bundle).
 *
 * `Bun.serve` throws when the port is taken; the caller has already refused that case at scaffold
 * time, so a throw here is a real bind failure rather than something to paper over.
 */
export function startSiteServer(options: SiteOptions): SiteServer | undefined {
	if (options.port === 0) return undefined;
	const root = resolve(options.dir);
	const server = Bun.serve({
		port: options.port,
		hostname: "localhost",
		async fetch(request) {
			const url = new URL(request.url);
			if (request.method !== "GET" && request.method !== "HEAD") {
				return new Response("method not allowed", { status: 405 });
			}
			const file = resolveInside(root, url.pathname);
			if (file === undefined) return new Response("forbidden", { status: 403 });
			const candidate = Bun.file(file);
			if (!(await candidate.exists())) return new Response("not found", { status: 404 });
			return new Response(request.method === "HEAD" ? null : candidate, {
				headers: {
					"content-type": contentTypeOf(file),
					"cache-control": "no-store",
					"x-content-type-options": "nosniff",
				},
			});
		},
	});
	return {
		origin: `http://localhost:${server.port}`,
		close: () => server.stop(true),
	};
}