/**
 * The document plan is cached per bridge and per window label, so the markup is stamped and the
 * bootstrap injected once instead of once per request. What a page must still see is untouched:
 * one nonce per response, admitted by that response's own policy, and the same document body.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { start, stopAll, testPlugin } from "./fixtures.ts";

afterEach(stopAll);

const DOCUMENT =
	'<!doctype html><html><head><title>x</title><script>window.authored = 1;</script></head>' +
	"<body><h1>app</h1></body></html>";

const nonces = (html: string): string[] =>
	[...html.matchAll(/<script nonce="([^"]+)"/gi)].map((match) => match[1] ?? "");

describe("the cached document plan", () => {
	test("two requests for one label share the plan but never the nonce", async () => {
		const bridge = start({ handlers: [testPlugin], indexHtml: DOCUMENT });
		const get = async (): Promise<{ html: string; csp: string }> => {
			const token = bridge.mintPageToken("main");
			const response = await fetch(`${bridge.url}/?window=main&token=${token}`);
			expect(response.status).toBe(200);
			return {
				html: await response.text(),
				csp: response.headers.get("content-security-policy") ?? "",
			};
		};

		const first = await get();
		const second = await get();
		// The plan is reused, so the body is the same markup around a per-response nonce.
		const firstNonce = nonces(first.html)[0] ?? "";
		const secondNonce = nonces(second.html)[0] ?? "";
		expect(firstNonce.length).toBeGreaterThan(0);
		expect(secondNonce.length).toBeGreaterThan(0);
		expect(secondNonce).not.toBe(firstNonce);
		expect(second.html).toBe(first.html.replaceAll(firstNonce, secondNonce));
		// Each response admits only its own nonce.
		expect(first.csp).toContain(`'nonce-${firstNonce}'`);
		expect(second.csp).toContain(`'nonce-${secondNonce}'`);
		expect(second.csp).not.toContain(firstNonce);
		// The authored inline script and the bootstrap are both still there.
		const bodies = nonces(second.html);
		expect(bodies.length).toBe(2);
		expect(second.html).toContain("window.authored = 1;");
		expect(second.html).toContain("installCrust");
	});
});
