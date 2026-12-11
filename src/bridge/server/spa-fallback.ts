/**
 * Which requests may be answered with a `--site` bundle's entry shell.
 *
 * A client-side route the crawl never saw is not a file, so the bridge has nothing to serve. The
 * fallback serves the entry document instead, but only to a request that actually asked for HTML: a
 * missing script, stylesheet, image or font must stay a named 404, because answering it with a page
 * turns one broken asset into a broken page with no error. A wildcard accept is not an HTML accept
 * for the same reason: a `fetch` sends one, and a fetch must never receive markup in place of the
 * bytes it wanted.
 */

/** Whether `Accept` names `text/html` (or an explicit `text/html` with parameters, bar `q=0`). */
export function acceptsHtml(accept: string | null): boolean {
	if (accept === null) return false;
	for (const range of accept.split(",")) {
		const [type, ...params] = range.split(";").map((part) => part.trim().toLowerCase());
		if (type !== "text/html") continue;
		const q = params.find((param) => param.startsWith("q="));
		if (q !== undefined && Number(q.slice(2)) === 0) continue;
		return true;
	}
	return false;
}
