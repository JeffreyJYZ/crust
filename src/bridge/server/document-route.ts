/**
 * The document route: the credential gate every served page passes, and the one mint redirect
 * left for a navigation URL that carries only the process seed.
 *
 * The document is the one route that *carries* a credential, so it is the one route that demands
 * one before serving anything: `windowUrl` puts `?token=` on every navigation URL, and a request
 * without it, or with a wrong one, answers `401`. That is what stops a local process from fetching
 * `/` and reading the bearer token out of the HTML, which made the token decorative.
 *
 * Split out of `handler.ts` when the gate pushed that file past the line cap.
 */
import { CrustError } from "../errors";
import { TOKEN_PARAM, tokenFromSearch, windowLabelFromSearch } from "../window-identity.ts";
import { documentResponse } from "./document-response.ts";
import { mintDocumentToken } from "./document-tokens.ts";
import { errorResponse, expiredDocumentResponse } from "./http.ts";
import type { BridgeState } from "./state.ts";

export interface DocumentRequest {
	state: BridgeState;
	request: Request;
	url: URL;
	/** The request's Origin header, already read by the handler. */
	origin: string | null;
	/** The CORS headers for that origin, already computed by the handler. */
	cors: Record<string, string> | undefined;
	/** Tokens allowed to mint a document; the host's process token by default. */
	seeds: ReadonlySet<string>;
	/** A document the handler already resolved, so the route does not look it up twice. */
	document?: string | Uint8Array | ArrayBuffer | Blob;
}

/**
 * Serve one document request, or the mint redirect a seed navigation gets.
 *
 * Every response is gated on the same token the navigation URL carries: the page reads it back
 * out of `location.search`, and a request with none, or a wrong one, answers `401` instead of the
 * HTML. That is what keeps the credential out of the reach of a local process that merely
 * fetches `/`.
 */
export async function serveDocument({
	state,
	request,
	url,
	origin,
	cors,
	seeds,
	document,
}: DocumentRequest): Promise<Response> {
	const presented = tokenFromSearch(url.search);
	if (presented === undefined || !state.labels.has(presented)) {
		// A navigation gets a page a person can read; an invoke gets the JSON envelope, because
		// a program reads that and this branch is only the document route (8.5.3).
		if (presented !== undefined) return expiredDocumentResponse(cors);
		return errorResponse(new CrustError("unauthorized", "missing or bad document token"), cors);
	}
	const label = windowLabelFromSearch(url.search);
	// Only a seed token may mint, and only on a real navigation (a top-level GET carries no
	// Origin; a page's `fetch` does). By default that is the host's process token alone: it
	// never reaches a page, because `crust dev` injects a minted document token instead and
	// `window.create` replaces any page-chosen `?window=` before the seed is appended.
	// Minting from a bound token would let a page holding `main` ask for `?window=admin` and
	// read the admin token out of the redirect. A document token only re-serves its document.
	if (seeds.has(presented) && origin === null) {
		const documentToken = mintDocumentToken(state.ledger, label);
		const location = new URL(request.url);
		location.searchParams.set(TOKEN_PARAM, documentToken);
		// Absolute, always. A path beginning `//` is protocol-relative: emitting it as a
		// relative Location handed the freshly minted token to that foreign host.
		// `new URL` keeps the path byte-exact, so the document still resolves on this bridge.
		return new Response(null, {
			status: 302,
			headers: { location: location.toString() },
		});
	}
	return await documentResponse({
		options: state.options,
		csp: state.csp,
		port: state.port(),
		windowLabel: label,
		document,
	});
}
