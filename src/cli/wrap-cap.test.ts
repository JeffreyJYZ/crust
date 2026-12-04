/**
 * The two `--offline` reads the page caps own: one GET for the title and the bundle, and a refusal
 * for a page past the bundle's own page cap.
 *
 * Kept apart from `wrap-offline.test.ts` so neither file passes the 200-line cap. The full offline
 * proof — a bundle that loads with the source server stopped — lives there.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, test } from "bun:test";

/** The marker the bundled page carries, so a bundle that loaded is provable. */
const MARKER = "crust-offline-cap-marker-9182";

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A page with one same-origin script, so a refusal cannot be blamed on an empty bundle. */
function pageHtml(): string {
	return (
		`<!doctype html><html><head><title>${MARKER}</title>` +
		`<script src="/app.js"></script></head><body></body></html>`
	);
}

test("a non-HTML response refuses the scaffold", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-cap-"));
	scratch.push(dir);
	const source = Bun.serve({
		port: 0,
		hostname: "localhost",
		fetch: () => new Response("{}", { headers: { "content-type": "application/json" } }),
	});
	servers.push(source);
	const { wrap } = await import("./wrap");
	const code = await wrap({
		dir,
		url: `http://localhost:${source.port}/`,
		name: "refused",
		offline: true,
	});
	expect(code).toBe(1);
	// No app was written: a scaffold that loads nothing is worse than none.
	expect(await Bun.file(join(dir, "refused", "crust.config.ts")).exists()).toBe(false);
});

test("a page with no same-origin asset refuses the scaffold", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-cap-"));
	scratch.push(dir);
	const source = Bun.serve({
		port: 0,
		hostname: "localhost",
		fetch: () =>
			new Response('<html><body><img src="https://elsewhere.invalid/x.png"></body></html>', {
				headers: { "content-type": "text/html" },
			}),
	});
	servers.push(source);
	const { wrap } = await import("./wrap");
	expect(
		await wrap({ dir, url: `http://localhost:${source.port}/`, name: "empty", offline: true }),
	).toBe(1);
});

test("one GET serves both the title and the bundle", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-cap-"));
	scratch.push(dir);
	let gets = 0;
	const source = Bun.serve({
		port: 0,
		hostname: "localhost",
		fetch: (request) => {
			if (new URL(request.url).pathname === "/") gets++;
			return new Response(pageHtml(), { headers: { "content-type": "text/html" } });
		},
	});
	servers.push(source);
	const { wrap } = await import("./wrap");
	const code = await wrap({
		dir,
		url: `http://localhost:${source.port}/`,
		name: "once",
		offline: true,
	});
	// The page read and the bundle are one response: a second GET is a second failure mode.
	expect([code, gets]).toEqual([0, 1]);
});

test("a page past the bundle's page cap refuses, and writes nothing", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-cap-"));
	scratch.push(dir);
	// Over the 8 MiB page cap, with a same-origin script so an empty bundle is not the reason.
	const body =
		`<!doctype html><html><head><title>big</title>` +
		`<script src="/app.js"></script>` +
		`</head><body>${"x".repeat(9 * 1024 * 1024)}</body></html>`;
	const source = Bun.serve({
		port: 0,
		hostname: "localhost",
		fetch: () => new Response(body, { headers: { "content-type": "text/html" } }),
	});
	servers.push(source);
	const { wrap } = await import("./wrap");
	const code = await wrap({
		dir,
		url: `http://localhost:${source.port}/`,
		name: "toobig",
		offline: true,
	});
	expect(code).toBe(1);
	// Half a document is the defect: nothing may reach disk.
	expect(await Bun.file(join(dir, "toobig", "public/site/index.html")).exists()).toBe(false);
});
