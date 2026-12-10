/**
 * The rewrite `crust wrap --offline` needs, and the shape the last defect hid behind: the bundler
 * writes every asset under `public/site/` while the surface loads `/site/index.html`, so a page
 * naming a root-absolute `/_assets/site.css` asked the bridge root for a file that was never there.
 *
 * Both halves are asserted: the document and its stylesheet carry `/site/...` afterwards, and every
 * mirrored file those references name is on disk, so a rewritten reference is never a link to
 * nothing. A relative reference keeps its bytes and its depth, and a cross-origin one is untouched.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, test } from "bun:test";

import { bundlePage } from "./wrap-bundle.ts";

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

const PAGE = `<!doctype html><html><head>
<link rel="stylesheet" href="/_assets/site.css">
<link rel="stylesheet" href="local.css">
</head><body>
<a href="/docs/page.html">docs</a>
<script src="/app.js"></script>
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
		"/app.js": ["window.app = 1;", "application/javascript"],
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
			return new Response(file[0], { headers: { "content-type": file[1] } });
		},
	});
	return server;
}

test("wrap rewrites root-absolute and same-origin refs under the bundle prefix", async () => {
	const source = serve();
	servers.push(source);
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-rewrite-"));
	scratch.push(dir);

	const result = await bundlePage(`http://127.0.0.1:${source.port}/`, dir);
	expect(result.ok).toBe(true);
	if (!result.ok) return;

	const site = join(dir, "public", "site");
	const html = await Bun.file(join(site, "index.html")).text();
	const css = await Bun.file(join(site, "_assets", "site.css")).text();

	expect(html).toContain('href="/site/_assets/site.css"');
	expect(html).toContain('href="/site/docs/page.html"');
	expect(html).toContain('src="/site/app.js"');
	expect(html).toContain("url(/site/img/bg.png)");
	expect(html).toContain('srcset="/site/img/a.png 1x, https://cdn.test/y.png 2x"');
	expect(css).toContain("url(/site/img/bg.png)");

	// Relative references keep their bytes: the page is written at its own path, so they still
	// resolve against the same depth they had against the source.
	expect(html).toContain('href="local.css"');
	expect(html).toContain('src="rel.js"');
	// Cross-origin ones are not yours to move.
	expect(html).toContain('src="https://cdn.test/x.png"');
	expect(html).toContain("https://cdn.test/y.png");

	// Nothing root-absolute survives without the prefix, in the document or its stylesheet.
	expect(html).not.toMatch(/(?:href|src)="\/(?!site\/)/);
	expect(css).not.toMatch(/url\(\/(?!site\/)/);
	expect(html).toContain(`src="/site/img/a.png"`);

	// Every mirrored path those references name exists, so a rewrite never points at nothing.
	for (const file of [
		"index.html",
		"_assets/site.css",
		"local.css",
		"app.js",
		"rel.js",
		"docs/page.html",
		"img/a.png",
		"img/bg.png",
	]) {
		expect([file, await Bun.file(join(site, file)).exists()]).toEqual([file, true]);
	}
});

test("a page naming only cross-origin assets is refused, not bundled empty", async () => {
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () =>
			new Response('<html><body><img src="https://elsewhere.invalid/x.png"></body></html>', {
				headers: { "content-type": "text/html" },
			}),
	});
	servers.push(server);
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-rewrite-"));
	scratch.push(dir);
	const result = await bundlePage(`http://127.0.0.1:${server.port}/`, dir);
	expect(result.ok).toBe(false);
});
