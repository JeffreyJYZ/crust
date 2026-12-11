/**
 * Where an offline bundle puts each asset, pinned against the measured neal.fun failure: the entry
 * document loaded from `public/site/battle-draw/index.html` while its JavaScript asked the bridge
 * root for `/_nuxt/static/<build>/manifest.js` at runtime, so the SPA never hydrated.
 *
 * A root-absolute reference is mirrored at the bridge root and a relative one beside the document
 * naming it, including a relative `url(...)` inside a stylesheet that was itself referenced
 * absolutely: that one resolves against the stylesheet's own served directory, so it lands there.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { bundlePage } from "./wrap-bundle.ts";

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0))
		await rm(dir, { recursive: true, force: true });
});

/** A server whose document is `entry`, and whose files are served at their own paths. */
function serve(
	entry: string,
	html: string,
	files: Record<string, [string, string]>,
): ReturnType<typeof Bun.serve> {
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === entry) {
				return new Response(html, {
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			const file = files[path];
			if (file === undefined) return new Response("404", { status: 404 });
			return new Response(file[0], {
				headers: { "content-type": file[1] },
			});
		},
	});
	servers.push(server);
	return server;
}

async function bundle(
	url: string,
): Promise<{ dir: string; outcome: Awaited<ReturnType<typeof bundlePage>> }> {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-placement-"));
	scratch.push(dir);
	return { dir, outcome: await bundlePage(url, dir) };
}

test("a Nuxt-shaped page keeps its runtime root paths and places relative ones beside it", async () => {
	const server = serve(
		"/battle-draw",
		`<html><head><script src="/_nuxt/static/1/manifest.js"></script></head>
		 <body><img src="./logo.svg"></body></html>`,
		{
			"/_nuxt/static/1/manifest.js": [
				"window.__NUXT__=1;",
				"application/javascript",
			],
			"/logo.svg": ["<svg/>", "image/svg+xml"],
		},
	);
	const { dir, outcome } = await bundle(
		`http://127.0.0.1:${server.port}/battle-draw`,
	);
	expect(outcome.ok).toBe(true);
	if (!outcome.ok) return;

	// The path the SPA asks for at runtime is now served from the bridge root.
	expect(
		await Bun.file(join(dir, "public/_nuxt/static/1/manifest.js")).exists(),
	).toBe(true);
	// A relative reference lands beside the entry document, which is where it resolves once served.
	expect(
		await Bun.file(join(dir, "public/site/battle-draw/logo.svg")).exists(),
	).toBe(true);
	expect(
		await Bun.file(
			join(dir, "public/site/battle-draw/index.html"),
		).exists(),
	).toBe(true);
	// And not at the root, where the served document never asks for it.
	expect(await Bun.file(join(dir, "public/logo.svg")).exists()).toBe(false);
});

test("a relative url() inside a root stylesheet lands beside that stylesheet", async () => {
	const server = serve(
		`/`,
		`<html><head><link rel="stylesheet" href="/css/site.css"></head></html>`,
		{
			"/css/site.css": ["body{background:url(img/x.png)}", "text/css"],
			"/css/img/x.png": ["png", "image/png"],
		},
	);
	const { dir, outcome } = await bundle(`http://127.0.0.1:${server.port}/`);
	expect(outcome.ok).toBe(true);
	if (!outcome.ok) return;

	expect(await Bun.file(join(dir, "public/css/site.css")).exists()).toBe(
		true,
	);
	expect(await Bun.file(join(dir, "public/css/img/x.png")).exists()).toBe(
		true,
	);
	expect(await Bun.file(join(dir, "public/img/x.png")).exists()).toBe(false);
	const css = await Bun.file(join(dir, "public/css/site.css")).text();
	expect(css).toContain("url(img/x.png)");
});

test("a root asset that would take one of the scaffold's own files is refused and named", async () => {
	const server = serve(
		"/",
		`<html><head><link rel="stylesheet" href="/style.css"></head>
		 <body><script src="/app.js"></script><script src="/bundle.js"></script></body></html>`,
		{
			"/style.css": ["body{}", "text/css"],
			"/app.js": ["window.chrome = 1;", "application/javascript"],
			"/bundle.js": ["window.page = 1;", "application/javascript"],
		},
	);
	const { dir, outcome } = await bundle(`http://127.0.0.1:${server.port}/`);
	expect(outcome.ok).toBe(true);
	if (!outcome.ok) return;

	const notes = outcome.value.notes.map((note) => note.text).join("\n");
	expect(notes).toContain("collides with the scaffold's own app.js");
	expect(notes).toContain("collides with the scaffold's own style.css");
	expect(outcome.value.files).not.toContain("public/app.js");
	expect(outcome.value.files).not.toContain("public/style.css");
	expect(await Bun.file(join(dir, "public/bundle.js")).exists()).toBe(true);
});
