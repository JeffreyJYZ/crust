/**
 * The origin the invoke path forwards to a plugin, and what `"self"` may reach. A page cannot
 * widen the origin it was served from, and `"self"` authorises the app's own origin without
 * exposing the token-gated document route. Split from `server.test.ts` for the line cap.
 */

import { afterEach, describe, expect, test } from "bun:test";
import {
	headers,
	invoke,
	ownOrigin,
	readJson,
	start,
	stopAll,
	testPlugin,
} from "./server/fixtures.ts";

afterEach(stopAll);

/** The marker only the embedded bundle carries, distinct from the app document. */
const MARKER = "crust-self-marker-9182";

describe("a page cannot claim an origin", () => {
	test("the handler sees the validated origin, never a body field", async () => {
		const bridge = start();
		const response = await invoke(
			bridge,
			headers(bridge, { authorization: `Bearer ${bridge.token}` }),
			{ plugin: "test", command: "origin", args: { origin: "http://evil.test" } },
		);
		expect(response.status).toBe(200);
		const body = await readJson(response);
		// The body's `origin` is ignored: only the validated request Origin reaches the handler.
		expect(body.result.origin).toBe(ownOrigin(bridge));
	});

	test("a foreign Origin is refused before any handler runs", async () => {
		const bridge = start();
		const response = await invoke(
			bridge,
			headers(bridge, {
				authorization: `Bearer ${bridge.token}`,
				origin: "http://evil.test",
			}),
			{ plugin: "test", command: "origin", args: {} },
		);
		expect(response.status).toBe(403);
	});
});

describe('"self" does not expose the app document', () => {
	test("the document route needs the token even from the self origin", async () => {
		const bridge = start({
			handlers: [testPlugin],
			indexHtml: "<html><body>APP-DOCUMENT</body></html>",
			assets: { "/site/index.html": `<html><body>${MARKER}</body></html>` },
		});
		const origin = ownOrigin(bridge);
		// The embedded bundle is served token-free from the app's own origin.
		const site = await fetch(`${bridge.url}/site/index.html`, { headers: { origin } });
		expect(site.status).toBe(200);
		expect(await site.text()).toContain(MARKER);
		// The app document itself is not: it answers 401 without the token, even from self.
		const doc = await fetch(`${bridge.url}/index.html`, { headers: { origin } });
		expect(doc.status).toBe(401);
		expect(await doc.text()).not.toContain("APP-DOCUMENT");
	});
});
