/**
 * The `--site` SPA fallback: a client-side route gets the entry shell, an asset keeps a named 404,
 * and both obey the same origin and traversal rules as any other request.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { acceptsHtml } from "./spa-fallback.ts";
import { readJson, start, stopAll, testPlugin } from "./fixtures.ts";

afterEach(stopAll);

const SHELL = "<html><body>shell</body></html>";

function bundle(extra: Record<string, string> = {}) {
	return start({
		handlers: [testPlugin],
		assets: { "/index.html": SHELL, "/app.js": "export const answer = 42;", ...extra },
		spaFallback: "index.html",
	});
}

describe("spa fallback", () => {
	test("Accept: text/html on a missing path returns the entry document with 200", async () => {
		const bridge = bundle();
		const response = await fetch(`${bridge.url}/settings/profile`, {
			headers: { accept: "text/html" },
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/html");
		expect(await response.text()).toContain("shell");
	});

	test("Accept: application/javascript keeps the named refusal, never HTML", async () => {
		const bridge = bundle();
		const response = await fetch(`${bridge.url}/settings/profile`, {
			headers: { accept: "application/javascript" },
		});
		expect(response.status).toBe(404);
		expect(response.headers.get("content-type")).toContain("application/json");
		const text = await response.clone().text();
		const body = await readJson(response);
		expect(body.error.code).toBe("not-found");
		expect(body.error.message).toContain("/settings/profile");
		expect(text).not.toContain("shell");
	});

	test("an existing file still serves unchanged, even for an HTML accept", async () => {
		const bridge = bundle();
		const response = await fetch(`${bridge.url}/app.js`, {
			headers: { accept: "text/html" },
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/javascript");
		expect(await response.text()).toBe("export const answer = 42;");
	});

	test("a traversal is refused before the fallback can serve anything", async () => {
		const bridge = bundle();
		for (const path of ["/%2e%2e%2fsecret.txt", "/..%2fsecret.txt"]) {
			const response = await fetch(`${bridge.url}${path}`, {
				headers: { accept: "text/html" },
			});
			expect(response.status).toBe(400);
			const text = await response.clone().text();
			const body = await readJson(response);
			expect(body.error.code).toBe("bad-request");
			expect(text).not.toContain("shell");
		}
	});

	test("the fallback is off when the config does not name an entry", async () => {
		const bridge = start({ handlers: [testPlugin], assets: { "/index.html": SHELL } });
		const response = await fetch(`${bridge.url}/settings`, {
			headers: { accept: "text/html" },
		});
		expect(response.status).toBe(401);
		const text = await response.clone().text();
		const body = await readJson(response);
		expect(body.error.code).toBe("unauthorized");
		expect(text).not.toContain("shell");
	});

	test("only an explicit text/html range counts, so */* and a q=0 are not HTML", () => {
		expect(acceptsHtml("text/html")).toBe(true);
		expect(acceptsHtml("text/html,application/xhtml+xml;q=0.9")).toBe(true);
		expect(acceptsHtml("text/html;q=0")).toBe(false);
		expect(acceptsHtml("*/*")).toBe(false);
		expect(acceptsHtml("application/javascript,*/*;q=0.1")).toBe(false);
		expect(acceptsHtml(null)).toBe(false);
	});
});
