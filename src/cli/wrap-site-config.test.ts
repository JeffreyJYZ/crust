/**
 * The two `--site` ends a crawl test cannot see: the generated config, which is the only thing that
 * turns the SPA fallback on, and the refusal when the entry page is not a document at all.
 *
 * A plain wrap must keep strict serving, so the absence of `spaFallback` is asserted as hard as its
 * presence: a fallback that leaks into every wrapped app answers a missing asset with a page.
 */

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, test } from "bun:test";

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function scratchDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-site-config-"));
	scratch.push(dir);
	return dir;
}

/** A one-page HTML site with one link, so `--site` has something to crawl. */
function pageServer(): string {
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: (request) =>
			new URL(request.url).pathname === "/"
				? new Response('<a href="/next">next</a>', {
						headers: { "content-type": "text/html; charset=utf-8" },
					})
				: new Response("<p>next</p>", {
						headers: { "content-type": "text/html; charset=utf-8" },
					}),
	});
	servers.push(server);
	return `http://127.0.0.1:${server.port}/`;
}

test("--site sets browser.spaFallback to the entry, and a plain wrap does not", async () => {
	const url = pageServer();
	const { wrap } = await import("./wrap");
	const siteDir = await scratchDir();
	expect(await wrap({ dir: siteDir, url, name: "site", site: true })).toBe(0);
	const siteConfig = await readFile(join(siteDir, "site", "crust.config.ts"), "utf8");
	expect(siteConfig).toContain(', spaFallback: "site/index.html"');
	// `--site` implies offline, so the surface origin is the app's own.
	expect(siteConfig).toContain('origins: ["self"]');

	const plainDir = await scratchDir();
	expect(await wrap({ dir: plainDir, url, name: "plain" })).toBe(0);
	const plainConfig = await readFile(join(plainDir, "plain", "crust.config.ts"), "utf8");
	expect(plainConfig).not.toContain(", spaFallback");
});

test("zero pages fails the run and writes no scaffold", async () => {
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () => new Response("{}", { headers: { "content-type": "application/json" } }),
	});
	servers.push(server);
	const dir = await scratchDir();
	const { wrap } = await import("./wrap");
	const code = await wrap({
		dir,
		url: `http://127.0.0.1:${server.port}/`,
		name: "empty",
		site: true,
	});
	expect(code).toBe(1);
	expect(await Bun.file(join(dir, "empty", "crust.config.ts")).exists()).toBe(false);
});
