/**
 * Response plumbing shared by every route: one JSON envelope, one error
 * envelope, and the content-type table the asset route serves from.
 */

import { CrustError, isCrustError, toCrustError, type SerializedCrustError } from "../errors";

const CONTENT_TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".map": "application/json; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
	".svg": "image/svg+xml",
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
	".wasm": "application/wasm",
	".webmanifest": "application/manifest+json",
};

export function headersFor(csp: string): Record<string, string> {
	return {
		"content-type": "text/html; charset=utf-8",
		"content-security-policy": csp,
		"x-content-type-options": "nosniff",
		"referrer-policy": "no-referrer",
		"cache-control": "no-store",
	};
}

export function jsonResponse(
	body: unknown,
	status = 200,
	extra?: Record<string, string>,
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
			...(extra ?? {}),
		},
	});
}

export function errorResponse(error: unknown, extra?: Record<string, string>): Response {
	const crustError: CrustError = isCrustError(error) ? error : toCrustError(error);
	const serialized: SerializedCrustError = crustError.toJSON();
	return jsonResponse({ ok: false, error: serialized }, crustError.status, extra);
}

/**
 * The 401 a *document* request gets when its credential is gone (8.5.3).
 *
 * JSON is the right body for an invoke, which a program reads. It is the wrong body for a document:
 * the browser renders it as a blank page with a fragment of text, which is what a reload of a revoked
 * token used to look like. This answers a page instead, and says what happened and what recovers it,
 * so a person and the app's own error handling both have something to act on.
 */
export function expiredDocumentResponse(extra?: Record<string, string>): Response {
	const body = `<!doctype html><meta charset="utf-8"><title>credential expired</title>
<body style="font:14px ui-sans-serif,system-ui;padding:2rem;line-height:1.6;background:#111;color:#eee">
<h1 style="font-size:1rem;font-weight:600">This window's bridge credential has expired</h1>
<p>It was revoked when its window closed, or the page reloaded after its document token was already
revoked. Reloading this address cannot fix it: the token in the URL is no longer issued.</p>
<p>Open a new window (<code>crust window.create</code>, or the app's own reopen) to get a fresh
credential. A program can tell this case apart with <code>status 401</code> and
<code>error.code === "unauthorized"</code>.</p>`;
	return new Response(body, {
		status: 401,
		headers: {
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
			"x-content-type-options": "nosniff",
			...(extra ?? {}),
		},
	});
}

export function contentTypeOf(pathname: string): string {
	const dot = pathname.lastIndexOf(".");
	const ext = dot === -1 ? "" : pathname.slice(dot).toLowerCase();
	return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

/**
 * A path whose last segment has no dot is a client-side route, not a file:
 * `/settings` falls back to the document so a page's own router can see it,
 * while `/missing.js` is a genuinely absent asset.
 */
export function hasExtension(pathname: string): boolean {
	const last = pathname.slice(pathname.lastIndexOf("/") + 1);
	return last.includes(".");
}

export function bearer(authorization: string | null): string | null {
	if (authorization === null) return null;
	const prefix = "Bearer ";
	return authorization.startsWith(prefix) ? authorization.slice(prefix.length) : null;
}
