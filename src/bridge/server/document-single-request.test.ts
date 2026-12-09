/**
 * One document request where the seed handshake took two.
 *
 * A configured window used to navigate with the process seed, so the first GET answered `302`
 * with a freshly minted document token and only the second GET got the document. `windowUrl` now
 * mints that token host-side (the mint `window.create` already used), bound to the window's label,
 * so the first GET serves the document directly and the seed never rides on the navigation URL.
 * The seed redirect stays for clients that still navigate with a seed URL by hand, and the
 * document route still refuses a request with no issued token.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { windowUrl } from "@/app-windows.ts";
import { tokenFromSearch } from "../window-identity.ts";
import { headers, invoke, start, stopAll, testPlugin } from "./fixtures.ts";

afterEach(stopAll);

const INDEX_HTML = "<html><head></head><body>hi</body></html>";

describe("one document request", () => {
	test("a windowUrl navigation serves the document on the first GET, with no seed on the URL", async () => {
		const bridge = start({ handlers: [testPlugin], indexHtml: INDEX_HTML });
		const url = windowUrl({ label: "worker", width: 800, height: 600 }, undefined, bridge);
		const presented = tokenFromSearch(new URL(url).search);
		expect(presented).toBeDefined();
		expect(presented).not.toBe(bridge.token);

		const minted = bridge.documentTokenCount();
		const served = await fetch(url, { redirect: "manual" });
		expect(served.status).toBe(200);
		expect(served.headers.get("location")).toBeNull();
		// Serving minted nothing: the token was issued host-side, before the navigation.
		expect(bridge.documentTokenCount()).toBe(minted);
		const html = await served.text();
		expect(html).toContain("hi");
		expect(html).not.toContain(bridge.token);
		expect(html).not.toContain(presented ?? "");

		// The minted token is a working credential, bound to this window's label.
		const echo = await invoke(
			bridge,
			headers(bridge, { authorization: `Bearer ${presented}` }),
			{
				plugin: "test",
				command: "echo",
				args: 1,
			},
		);
		expect(echo.status).toBe(200);
	});

	test("the old seed handshake still works: 302 mint, then the document", async () => {
		const bridge = start({ handlers: [testPlugin], indexHtml: INDEX_HTML });
		const seedUrl = `${bridge.url}/?token=${bridge.token}&window=main`;
		const minted = await fetch(seedUrl, { redirect: "manual" });
		expect(minted.status).toBe(302);
		const location = minted.headers.get("location");
		expect(location).not.toBeNull();
		const documentToken = tokenFromSearch(new URL(location ?? "").search);
		expect(documentToken).toBeDefined();
		expect(documentToken).not.toBe(bridge.token);

		const served = await fetch(location ?? "", { redirect: "manual" });
		expect(served.status).toBe(200);
		expect(await served.text()).toContain("hi");
	});
});

describe("the token gate after the collapse", () => {
	test("a later request with no valid token is still refused", async () => {
		const bridge = start({ handlers: [testPlugin], indexHtml: INDEX_HTML });
		const url = windowUrl({ label: "worker", width: 800, height: 600 }, undefined, bridge);
		const presented = tokenFromSearch(new URL(url).search);
		expect((await fetch(url, { redirect: "manual" })).status).toBe(200);

		// No token at all, and a well-formed token the bridge never issued, both refuse.
		expect((await fetch(`${bridge.url}/`, { redirect: "manual" })).status).toBe(401);
		const bogus = `${bridge.url}/?token=${crypto.randomUUID()}&window=worker`;
		expect((await fetch(bogus, { redirect: "manual" })).status).toBe(401);

		// So does an invoke carrying no credential.
		const unauthenticated = await invoke(bridge, headers(bridge), {
			plugin: "test",
			command: "echo",
			args: 1,
		});
		expect(unauthenticated.status).toBe(401);

		// And the document token still cannot mint for another label: presenting it with a
		// different `?window=` serves its own document, mints nothing, and redirects nowhere.
		const minted = bridge.documentTokenCount();
		const rebound = await fetch(`${bridge.url}/?token=${presented}&window=admin`, {
			redirect: "manual",
		});
		expect(rebound.status).toBe(200);
		expect(rebound.headers.get("location")).toBeNull();
		expect(bridge.documentTokenCount()).toBe(minted);
	});
});
