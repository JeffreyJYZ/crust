/**
 * Where each reference lands in an offline bundle, and the shape the last defect hid behind: a page
 * whose JavaScript asked the bridge for `/_nuxt/...` at runtime, while the bundler had written every
 * asset under `public/site/`. A root-absolute reference is now mirrored at the bridge root, so both
 * a static `src` and a runtime `fetch` of that path resolve, and a relative one lands beside the
 * document that names it.
 *
 * Both halves are asserted: the document and its stylesheet keep their root paths, and every placed
 * file is on disk at the tree its own spelling earns it.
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

const PAGE = `<!doctype html><html><head>
<link rel="stylesheet" href="/_assets/site.css">
<link rel="stylesheet" href="local.css">
</head><body>
<a href="/docs/page.html">docs</a>
<script src="/bundle.js"></script>
<script src="rel.js"></script>
<img src="IMG_ABSOLUTE" alt="">
<img src="https://cdn.test/x.png" alt="">
<img srcset="/img/a.png 1x, https://cdn.test/y.png 2x" alt="">
<div style="background-image:url(/img/bg.png)"></div>
</body></html>`;

/** A page and its assets, one per path, with the absolute same-origin image filled in later. */
function serve(): ReturnType<typeof Bun.serve> {
	const files: Record<string, [string, string]> = {
		"/_assets/site.css": ["body{background:url(/img/bg.png)}", "text/css"],
		"/local.css": [".local{color:red}", "text/css"],
		"/bundle.js": ["window.app = 1;", "application/javascript"],
		"/rel.js": ["window.rel = 1;", "application/javascript"],
		"/docs/page.html": ["<p>docs</p>", "text/html"],
		"/img/a.png": ["png", "image/png"],
		"/img/bg.png": ["png", "image/png"],
	};
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/") {
				const absolute = `${new URL(request.url).origin}/img/a.png`;
				return new Response(PAGE.replace("IMG_ABSOLUTE", absolute), {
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
	return server;
}

test("root refs land at the bridge root, relative ones beside the document", async () => {
	const source = serve();
	servers.push(source);
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-rewrite-"));
	scratch.push(dir);

	const result = await bundlePage(`http://127.0.0.1:${source.port}/`, dir);
	expect(result.ok).toBe(true);
	if (!result.ok) return;

	const site = join(dir, "public", "site");
	const html = await Bun.file(join(site, "index.html")).text();
	const css = await Bun.file(
		join(dir, "public", "_assets", "site.css"),
	).text();

	// Root-absolute references keep their bytes: they are mirrored at the bridge root, so a static
	// `src` and a runtime `fetch` of the same path both resolve.
	expect(html).toContain('href="/_assets/site.css"');
	expect(html).toContain('href="/docs/page.html"');
	expect(html).toContain('src="/bundle.js"');
	expect(html).toContain('src="/img/a.png"');
	expect(html).toContain("url(/img/bg.png)");
	expect(html).toContain('srcset="/img/a.png 1x, https://cdn.test/y.png 2x"');
	expect(css).toContain("url(/img/bg.png)");

	// Relative references keep their bytes and land beside the document: the page is served at
	// `/site/index.html`, so `local.css` resolves to `/site/local.css`.
	expect(html).toContain('href="local.css"');
	expect(html).toContain('src="rel.js"');
	// Cross-origin ones are not yours to move.
	expect(html).toContain('src="https://cdn.test/x.png"');
	expect(html).toContain("https://cdn.test/y.png");
	// Nothing carries the old `/site` prefix, which was the defect.
	expect(html).not.toContain("/site/");
	expect(css).not.toContain("/site/");

	// Every placed path exists, and at the tree its own spelling earns it.
	for (const file of [
		"public/site/index.html",
		"public/_assets/site.css",
		"public/bundle.js",
		"public/docs/page.html",
		"public/img/a.png",
		"public/img/bg.png",
		"public/site/local.css",
		"public/site/rel.js",
	]) {
		expect([file, await Bun.file(join(dir, file)).exists()]).toEqual([
			file,
			true,
		]);
	}
	// Nothing was written beside the entry page that the page does not ask for.
	expect(await Bun.file(join(site, "app.js")).exists()).toBe(false);
	expect(await Bun.file(join(site, "img", "a.png")).exists()).toBe(false);
});

test("a page naming only cross-origin assets is refused, not bundled empty", async () => {
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () =>
			new Response(
				'<html><body><img src="https://elsewhere.invalid/x.png"></body></html>',
				{
					headers: { "content-type": "text/html" },
				},
			),
	});
	servers.push(server);
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-rewrite-"));
	scratch.push(dir);
	const result = await bundlePage(`http://127.0.0.1:${server.port}/`, dir);
	expect(result.ok).toBe(false);
});
