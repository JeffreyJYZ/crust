/**
 * The served document: the app's markup with the per-response nonce stamped on its inline
 * scripts and the bridge bootstrap injected where the parser reaches it first.
 *
 * The nonce and the bootstrap are the only parts that change per response, so the markup is
 * planned once per window label: every nonce position is marked, and each response joins the
 * parts with its own nonce. Split out of `assets.ts` when the plan pushed that file past the
 * line cap.
 */
import { bootstrapSource, type CrustConfig } from "../client";
import { bodyText, assetText, injectBootstrap } from "./assets.ts";
import { defaultCsp, nonceSource, stampInlineScripts } from "./csp.ts";
import { RELOAD_ENV } from "./events.ts";
import { headersFor } from "./http.ts";
import type { StartBridgeOptions } from "./types.ts";

const EMPTY_DOCUMENT = [
	"<!doctype html>",
	"<html>",
	'<head><meta charset="utf-8"><title>crust</title></head>',
	"<body><p>crust bridge is running, but no frontend was given to startBridge.</p></body>",
	"</html>",
].join("\n");

const PLANS_PER_BRIDGE = 8;
const documentPlans = new WeakMap<StartBridgeOptions, Map<string, PlanEntry>>();

interface PlanEntry {
	/** The markup the plan was built from: a changed document is rebuilt, never served stale. */
	html: string;
	plan: readonly string[];
}

/** The plan for one document: its markup split around the nonce, nothing else per request. */
function buildPlan(html: string, port: number, windowLabel: string | undefined): string[] {
	// A random marker cannot occur in the app's markup or the bootstrap, so splitting on it
	// cannot mistake app text for a nonce position.
	const marker = `\u0000${crypto.randomUUID()}\u0000`;
	// The label the bridge itself saw on the document request, not one the page claims: it is
	// written into the page's config so `window.label` can answer the window that asked for this
	// document. A request that named none injects none, and the command refuses by name.
	//
	// The token is deliberately *not* here: the handler only serves this document to a request
	// that already presented it, and the page reads it back out of `location.search`. Serialising
	// it into the HTML is what made it decorative, any local process could fetch `/` and read it.
	const config: CrustConfig = {
		baseUrl: "",
		port,
		...(windowLabel ? { window: windowLabel } : {}),
	};
	// The document's own inline scripts, the runtime's `invoke` shim chief among them, are
	// authored markup, so they are stamped here. A tag a *later* injection adds carries no nonce
	// and `script-src 'self' 'nonce-…'` refuses it; that is the door this closes.
	// The snippet is the bootstrap's *source*, not a `<script>` element: `injectBootstrap` builds
	// the element around it. Passing an element nests one script inside another, and the parser
	// ends the outer script at the inner `</script>`, so the page receives a truncated body that
	// throws on its first `<` and `window.crust` never installs.
	const injected = injectBootstrap(
		stampInlineScripts(html, marker),
		bootstrapSource(config),
		marker,
	);
	return injected.split(marker);
}

function planFor(
	options: StartBridgeOptions,
	html: string,
	port: number,
	windowLabel: string | undefined,
): readonly string[] {
	let plans = documentPlans.get(options);
	if (plans === undefined) {
		plans = new Map();
		documentPlans.set(options, plans);
	}
	const key = `${port}\u0000${windowLabel ?? ""}`;
	const cached = plans.get(key);
	if (cached !== undefined && cached.html === html) return cached.plan;
	const plan = buildPlan(html, port, windowLabel);
	// Bounded: a page can mint a label per window, and each plan holds a whole document.
	if (plans.size >= PLANS_PER_BRIDGE) plans.delete(plans.keys().next().value as string);
	plans.set(key, { html, plan });
	return plan;
}

export async function documentResponse(handle: {
	options: StartBridgeOptions;
	/** An app's own policy; absent means the default policy plus this response's nonce. */
	csp: string | undefined;
	port: number;
	/** The window this document is for, read from the request URL by `handler.ts`. */
	windowLabel?: string;
	/** A document the caller already resolved, so the route does not look it up twice. */
	document?: string | Uint8Array | ArrayBuffer | Blob;
}): Promise<Response> {
	const { options, csp, port, windowLabel, document } = handle;
	// Plain-HTML dev edits public/index.html under a running bridge, but `indexHtml` is the
	// snapshot read at startup. When the dev reload signal is active, read fresh from disk so
	// the reload the client performs actually shows the edit. A built app has no root and no
	// signal, so it keeps the embedded snapshot.
	const live =
		options.root !== undefined && process.env[RELOAD_ENV] !== undefined
			? await assetText("/index.html", options)
			: null;
	const html =
		live ??
		(document === undefined ? undefined : await bodyText(document)) ??
		options.indexHtml ??
		(await assetText("/index.html", options)) ??
		EMPTY_DOCUMENT;
	// One nonce per response, never cached: the value the CSP admits and the value the bootstrap
	// carries are the same string, so two documents never share an inline script's permission.
	const nonce = nonceSource();
	// Only the steady document is planned: a live-reloaded one changes per request, so it takes
	// the same single build the plan was cached from.
	const plan =
		html === options.indexHtml
			? planFor(options, html, port, windowLabel)
			: buildPlan(html, port, windowLabel);
	// An app's `security.csp` wins whole. The nonce is still computed for the bootstrap above, and a
	// caller who replaces `script-src` owns the consequence, rewriting their string would silently
	// change a policy they wrote deliberately.
	return new Response(plan.join(nonce), { headers: headersFor(csp ?? defaultCsp(nonce)) });
}
