/**
 * 8.5.1 / 8.5.2 / 8.5.3, end to end through the real bridge.
 *
 * A window that dies by any other route than `window.close` used to leave a live bearer token and its
 * event stream subscribed. And a *reload* of a revoked document answered JSON, which a browser shows
 * as a blank page — the app could neither see what happened nor act on it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { headers, SseReader, start, stopAll, testPlugin } from "./fixtures.ts";

afterEach(async () => {
	await stopAll();
});

describe("a revoked window", () => {
	test("its invoke is refused and its stream is detached", async () => {
		const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
		const token = bridge.mintPageToken("worker");
		const streamed = await fetch(
			`${bridge.url}/_crust/events?token=${encodeURIComponent(token)}`,
			{ headers: { origin: bridge.url } },
		);
		const reader = new SseReader(streamed.body as unknown as { getReader(): any });
		expect((await reader.next())?.event).toBe("crust:ready");
		expect(bridge.revokeWindow("worker")).toBe(1);
		await reader.close();
		const response = await fetch(`${bridge.url}/_crust/invoke`, {
			method: "POST",
			headers: headers(bridge, { authorization: `Bearer ${token}` }),
			body: JSON.stringify({ plugin: "test", command: "echo", args: {} }),
		});
		expect(response.status).toBe(401);
	});

	test("a reload of the revoked document answers a page that explains itself", async () => {
		const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
		const token = bridge.mintPageToken("worker");
		bridge.revokeWindow("worker");
		// This is exactly what a reload sends: the URL's token, already revoked.
		const response = await fetch(`${bridge.url}/?token=${encodeURIComponent(token)}`, {
			headers: { origin: bridge.url },
		});
		expect(response.status).toBe(401);
		expect(response.headers.get("content-type")).toContain("text/html");
		const body = await response.text();
		// The page must say what happened and what recovers it, not show blank space.
		expect(body).toContain("credential has expired");
		expect(body).toContain("window.create");
		expect(body).toContain("401");
	});

	test("a missing token is still the JSON refusal a program can read", async () => {
		const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
		const response = await fetch(`${bridge.url}/`, { headers: { origin: bridge.url } });
		expect(response.status).toBe(401);
		expect(response.headers.get("content-type")).toContain("application/json");
		expect(await response.json()).toMatchObject({ ok: false, error: { code: "unauthorized" } });
	});
});
