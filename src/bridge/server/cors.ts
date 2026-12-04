/**
 * The origin gate: own origin, plus any explicitly configured dev origin
 * (`crust dev` / Vite).
 *
 * An absent `Origin` is allowed, because it is not a cross-origin request. A
 * browser always sends `Origin` on one, and WebKitGTK's `EventSource` sends none
 * at all on a same-origin GET (measured 2026-11-16) — refusing it killed every
 * plugin event on Linux while POST kept working. The bearer token is the
 * credential; this gate rejects only a *present* and foreign origin.
 */

import { CrustError } from "../errors";
import { errorResponse } from "./http.ts";
import type { StartBridgeOptions } from "./types.ts";

export const HOST = "127.0.0.1";

export function normalizeDevOrigins(value: StartBridgeOptions["devOrigin"]): string[] {
	if (value === undefined || value === null) return [];
	if (typeof value === "string") return value.length === 0 ? [] : [value];
	return [...value].filter((origin) => typeof origin === "string" && origin.length > 0);
}

/** Both hostnames a page may have been loaded from; the bind address is the IP. */
function ownOrigins(port: number): string[] {
	return [`http://${HOST}:${port}`, `http://localhost:${port}`];
}

export function corsHeaders(
	origin: string | null,
	devOrigins: readonly string[],
): Record<string, string> | undefined {
	if (origin === null) return undefined;
	if (!devOrigins.includes(origin)) return undefined;
	// The page the bridge serves itself is same-origin and gets no CORS headers,
	// even while a dev origin is configured.
	return { "access-control-allow-origin": origin, vary: "origin" };
}

export function allowedOrigin(
	origin: string | null,
	devOrigins: readonly string[],
	port: number,
): boolean {
	// No Origin means no cross-origin request; the token gate below is the
	// credential. A hostile page always sends its own Origin, and is refused.
	if (origin === null) return true;
	if (ownOrigins(port).includes(origin)) return true;
	return devOrigins.includes(origin);
}

/**
 * The request's `Origin`, but only when the gate above accepted it and it carried one.
 *
 * This is the value the invoke path forwards to plugins as `ctx.origin`: the bridge's own
 * origin or a configured dev origin, or `undefined`. A page cannot widen it — a foreign
 * `Origin` never reaches here, and an absent one stays absent rather than becoming a claim.
 */
export function validatedOrigin(
	origin: string | null,
	devOrigins: readonly string[],
	port: number,
): string | undefined {
	if (origin === null) return undefined;
	return allowedOrigin(origin, devOrigins, port) ? origin : undefined;
}

export function preflight(request: Request, devOrigins: readonly string[]): Response {
	const origin = request.headers.get("origin");
	if (origin !== null && devOrigins.includes(origin)) {
		return new Response(null, {
			status: 204,
			headers: {
				"access-control-allow-origin": origin,
				"access-control-allow-methods": "POST, GET, OPTIONS",
				"access-control-allow-headers": "authorization, content-type",
				"access-control-max-age": "600",
				vary: "origin",
			},
		});
	}
	return errorResponse(new CrustError("bad-origin", "preflight not allowed"));
}
