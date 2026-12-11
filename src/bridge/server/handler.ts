/**
 * The request gate, in the order the bridge has always applied it: preflight,
 * asset, then the document (token required), then origin, then token, then events
 * or invoke.
 *
 * The document is the one route that *carries* a credential, so it is the one
 * route that demands one before serving anything: `windowUrl` puts `?token=` on
 * every navigation URL, and a request without it, or with a wrong one, answers
 * `401`. That is what stops a local process from fetching `/` and reading the
 * bearer token out of the HTML, which made the token decorative.
 * Assets stay token-free: they hold no credential, and the page requests them
 * with plain `<script src>` URLs that carry no query string.
 */
import { CrustError } from "../errors";
import { logEvent } from "@/logging/logger";
import { refuseRecord } from "@/logging/records";
import { tokenFromSearch } from "../window-identity.ts";
import { assetBody, documentBody } from "./assets.ts";
import { isUnbundledPage } from "./assets-unbundled.ts";
import { unbundledPageResponse } from "./unbundled-page.ts";
import { allowedOrigin, corsHeaders, preflight, validatedOrigin } from "./cors.ts";
import { serveDocument } from "./document-route.ts";
import { documentResponse } from "./document-response.ts";
import { bearer, contentTypeOf, errorResponse, hasExtension } from "./http.ts";
import { acceptsHtml } from "./spa-fallback.ts";
import { invokeRequest } from "./invoke.ts";
import { PAGE_LOG_PATH, pageLogRequest } from "./page-log.ts";
import type { BridgeState } from "./state.ts";

export const INVOKE_PATH = "/_crust/invoke";
export const EVENTS_PATH = "/_crust/events";

export function createHandler(state: BridgeState): (request: Request) => Promise<Response> {
	// The process token is the only seed unless the caller says otherwise. Keep it explicit: a
	// credential handed to a page is never allowed to mint a token for a label of the page's choosing.
	const seeds = state.seedTokens ?? new Set([state.token]);

	return async function fetch(request: Request): Promise<Response> {
		const { options, token, devOrigins, events } = state;
		const url = new URL(request.url);
		const origin = request.headers.get("origin");
		const cors = corsHeaders(origin, devOrigins);

		if (request.method === "OPTIONS") return preflight(request, devOrigins);

		const route = (document?: string | Uint8Array | ArrayBuffer | Blob): Promise<Response> =>
			serveDocument({ state, request, url, origin, cors, seeds, document });

		// A `--site` bundle answers a client-side route with its entry shell, and nothing else may
		// get that shell: a request that did not ask for HTML keeps a named 404 rather than a page
		// that silently breaks it. Off unless the app config named an entry.
		const spaShell = async (): Promise<Response | null> => {
			if (options.spaFallback === undefined) return null;
			const refusal = errorResponse(new CrustError("not-found", url.pathname), cors);
			if (!acceptsHtml(request.headers.get("accept"))) return refusal;
			const entry = await assetBody(options.spaFallback, options);
			if (entry === null) return refusal;
			// The shell is the app's own markup, which carries no credential, so it is served
			// without the document token: a navigation to a client-side route has no token to
			// present, and the entry's markup is already inside the bundle.
			return await documentResponse({
				options,
				csp: state.csp,
				port: state.port(),
				document: entry,
			});
		};

		// The document is the one route that carries a credential, so it is the one route that
		// demands one before serving anything. Every navigation URL `windowUrl` builds carries
		// `?token=`, and the page reads it back out of `location.search`; a request with none, or
		// with a wrong one, answers `401` and never the page.
		if (
			(request.method === "GET" || request.method === "HEAD") &&
			!url.pathname.startsWith("/_crust/")
		) {
			try {
				if (!allowedOrigin(origin, devOrigins, state.port())) {
					logEvent(refuseRecord({ reason: "origin", detail: origin ?? "absent" }));
					return errorResponse(
						new CrustError("bad-origin", `origin not allowed: ${origin ?? "<absent>"}`),
						cors,
					);
				}
				if (url.pathname === "/" || url.pathname === "/index.html") {
					return await route();
				}
				// Assets stay token-free: they carry no credential and the page requests them with
				// bare `<script src>` URLs.
				const body = await assetBody(url.pathname, options);
				if (body !== null) {
					return new Response(body, {
						headers: {
							"content-type": contentTypeOf(url.pathname),
							"cache-control": "no-store",
							"x-content-type-options": "nosniff",
						},
					});
				}
				// A route gets the document; a tokenless path into the bundle gets 404.
				if (!hasExtension(url.pathname)) {
					// One lookup for both the existence check and the body the response serves.
					const document = await documentBody(options);
					if (document !== null) {
						const hasToken = tokenFromSearch(url.search) !== undefined;
						if (await isUnbundledPage(url.pathname, hasToken, options)) {
							return unbundledPageResponse(
								url.pathname,
								request.headers.get("accept"),
								cors,
							);
						}
						const shell = await spaShell();
						if (shell !== null) return shell;
						return await route(document);
					}
				}
				// A missing file under a `--site` bundle gets the shell or a named 404, never the
				// document token's refusal: that answers a page for an asset that could not exist.
				const shell = await spaShell();
				if (shell !== null) return shell;
			} catch (error) {
				return errorResponse(error, cors);
			}
		}

		// A request with no Origin is not a cross-origin request, so it is not the
		// origin gate's business: WebKitGTK's EventSource sends none on a
		// same-origin GET, and the token below is the credential either way. A
		// *present* and foreign Origin is a hostile page, and stays refused.
		if (!allowedOrigin(origin, devOrigins, state.port())) {
			logEvent(refuseRecord({ reason: "origin", detail: origin ?? "absent" }));
			return errorResponse(
				new CrustError("bad-origin", `origin not allowed: ${origin ?? "<absent>"}`),
				cors,
			);
		}

		const headerToken = bearer(request.headers.get("authorization"));
		// EventSource cannot set headers, so the stream also accepts `?token=`.
		const queryToken = url.pathname === EVENTS_PATH ? url.searchParams.get("token") : null;
		// Only tokens the bridge issued are credentials: the process token for a dev-server page,
		// or a per-document token minted by `serveDocument`. A token that was never issued is refused
		// even when it is a well-formed UUID a page invented.
		const issued = (value: string | null): value is string =>
			value !== null && state.labels.has(value);
		if (!issued(headerToken) && !issued(queryToken)) {
			logEvent(refuseRecord({ reason: "token", detail: url.pathname }));
			return errorResponse(
				new CrustError("unauthorized", "missing or bad bearer token"),
				cors,
			);
		}

		if (url.pathname === EVENTS_PATH && request.method === "GET") {
			const credential = headerToken ?? queryToken ?? token;
			return events.stream(state.port(), cors, state.labels.get(credential), credential);
		}

		if (url.pathname === PAGE_LOG_PATH && request.method === "POST") {
			return await pageLogRequest(
				request,
				cors,
				state.labels.get(headerToken ?? queryToken ?? token),
			);
		}

		if (url.pathname === INVOKE_PATH && request.method === "POST") {
			// The label bound to the credential is the only authority for the capability gate.
			// `invokeRequest` still reads the body/query label as a routing hint for `ctx.window`.
			const credential = headerToken ?? queryToken ?? token;
			const authority = state.labels.get(credential);
			// The origin gate above already accepted a present `Origin`; this forwards it only
			// when it did, so `ctx.origin` is the bridge's own origin or a configured dev origin.
			const callOrigin = validatedOrigin(origin, devOrigins, state.port());
			return await invokeRequest(
				request,
				url,
				state.run,
				cors,
				authority,
				credential,
				state.limiter,
				undefined,
				callOrigin,
			);
		}

		return errorResponse(new CrustError("not-found", url.pathname), cors);
	};
}
