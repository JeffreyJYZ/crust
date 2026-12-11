/**
 * The `--site` crawl: depth, the page cap, external links, a 404 page and the directory-shaped
 * placement, all against a real `Bun.serve` so the fetch, the caps and the writes are the ones a
 * user gets.
 *
 * The report is the assertion target as much as the files are: a skip that is not named is the
 * defect this file exists to catch, so every case reads `report.skipped` and the file tree.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, test } from "bun:test";

import { crawlSite, SITE_DEFAULT_BYTES, SITE_DEFAULT_PAGES } from "./wrap-site.ts";
import type { SiteReport } from "./wrap-site-report.ts";

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

interface Route {
	body: string;
	type?: string;
	status?: number;
}

/** A real server over a path map, recording every path it answered. */
function siteServer(routes: Record<string, Route>): { origin: string; hits: string[] } {
	const hits: string[] = [];
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: (request) => {
			const path = new URL(request.url).pathname;
			hits.push(path);
			const route = routes[path];
			if (route === undefined) {
				return new Response("not found", {
					status: 404,
					headers: { "content-type": "text/plain" },
				});
			}
			return new Response(route.body, {
				status: route.status ?? 200,
				headers: { "content-type": route.type ?? "text/html; charset=utf-8" },
			});
		},
	});
	servers.push(server);
	return { origin: `http://127.0.0.1:${server.port}`, hits };
}

/** A fresh scaffold directory, cleaned up by the suite. */
async function scratchDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-site-"));
	scratch.push(dir);
	return dir;
}

/** `crawlSite` for a page-only test, failing loudly when the crawl refused. */
async function crawl(url: string, caps = {}): Promise<SiteReport> {
	const dir = await scratchDir();
	const outcome = await crawlSite(url, dir, {
		depth: 1,
		maxPages: SITE_DEFAULT_PAGES,
		maxBytes: SITE_DEFAULT_BYTES,
		...caps,
	});
	if (!outcome.ok) throw new Error(outcome.message);
	return outcome.value.report;
}

/** The one skip naming `url`, so "counted" and "named" are the same assertion. */
function skipFor(report: SiteReport, url: string) {
	return report.skipped.find((skip) => skip.url === url);
}

test("depth 1 bundles the entry and every page it links, depth 0 the entry alone", async () => {
	const site = siteServer({
		"/": { body: '<a href="/a">a</a><a href="/b">b</a>' },
		"/a": { body: '<a href="/deep">deep</a>' },
		"/b": { body: '<a href="/deep">deep</a>' },
		"/deep": { body: "<p>deep</p>" },
	});
	const atDepthOne = await crawl(`${site.origin}/`);
	expect(atDepthOne.pages).toBe(3);
	expect(skipFor(atDepthOne, `${site.origin}/deep`)?.reason).toBe("depth");

	const atDepthZero = await crawl(`${site.origin}/`, { depth: 0 });
	expect(atDepthZero.pages).toBe(1);
	expect(skipFor(atDepthZero, `${site.origin}/a`)?.reason).toBe("depth");
	expect(site.hits.filter((path) => path === "/deep")).toHaveLength(0);
});

test("an external link is counted and named, and never fetched", async () => {
	const external = siteServer({ "/x": { body: "<p>elsewhere</p>" } });
	const site = siteServer({ "/": { body: `<a href="${external.origin}/x">out</a>` } });
	const report = await crawl(`${site.origin}/`);
	expect(report.pages).toBe(1);
	expect(skipFor(report, `${external.origin}/x`)?.reason).toBe("external");
	expect(report.externalHosts).toEqual([new URL(external.origin).host]);
	expect(external.hits).toHaveLength(0);
});

test("the page cap stops the crawl and names the page it stopped", async () => {
	const links = Array.from({ length: 5 }, (_, at) => `<a href="/p${at}">p</a>`).join("");
	const routes: Record<string, Route> = { "/": { body: links } };
	for (let at = 0; at < 5; at++) routes[`/p${at}`] = { body: "<p>page</p>" };
	const site = siteServer(routes);
	const report = await crawl(`${site.origin}/`, { maxPages: 2, depth: 1 });
	expect(report.pages).toBe(2);
	const capped = report.skipped.filter((skip) => skip.reason === "cap");
	expect(capped.length).toBeGreaterThan(0);
	expect(capped[0]?.detail).toBe("2 pages");
});

test("a page that answers 404 is named and does not abort the crawl", async () => {
	const site = siteServer({
		"/": { body: '<a href="/missing">gone</a><a href="/ok">here</a>' },
		"/ok": { body: "<p>ok</p>" },
	});
	const report = await crawl(`${site.origin}/`);
	expect(report.pages).toBe(2);
	const missing = skipFor(report, `${site.origin}/missing`);
	expect(missing?.reason).toBe("error");
	expect(missing?.detail).toContain("404");
});

test("a directory-shaped path still writes index.html", async () => {
	const site = siteServer({
		"/": { body: '<a href="/guide">guide</a>' },
		"/guide": { body: "<h1>guide</h1>" },
	});
	const dir = await scratchDir();
	const outcome = await crawlSite(`${site.origin}/`, dir, {
		depth: 1,
		maxPages: SITE_DEFAULT_PAGES,
		maxBytes: SITE_DEFAULT_BYTES,
	});
	if (!outcome.ok) throw new Error(outcome.message);
	const files = [
		"public/site/index.html",
		"public/site/guide/index.html",
	];
	for (const file of files) {
		expect([file, await Bun.file(join(dir, file)).exists()]).toEqual([file, true]);
	}
});
