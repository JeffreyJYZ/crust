import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

import { afterEach, expect, test } from "bun:test";

import { bundlePage } from "./wrap-bundle.ts";
import { startBridge } from "../bridge/server.ts";
import { definePlugin } from "@/plugins/define.ts";

const plugin = definePlugin({ name: "test", commands: { echo: (args: unknown) => args } });

const REPO = resolve(import.meta.dir, "..", "..");
const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];
const bridges: Array<{ stop: () => Promise<void> }> = [];

afterEach(async () => {
	for (const b of bridges.splice(0)) await b.stop();
	for (const s of servers.splice(0)) s.stop(true);
	for (const d of scratch.splice(0)) await rm(d, { recursive: true, force: true });
});

import { readdirSync as rd } from "node:fs";
function walk(dir: string, base = dir): string[] {
	const out: string[] = [];
	for (const entry of rd(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...walk(full, base));
		else out.push(full.slice(base.length + 1));
	}
	return out;
}

test("wrap rewrites root-absolute refs to the bundle prefix", async () => {
	const dir = await mkdtemp(join(REPO, ".scratch-wrap-rewrite-"));
	scratch.push(dir);
	const source = Bun.serve({
		port: 0,
		hostname: "localhost",
		fetch(req) {
			const u = new URL(req.url);
			if (u.pathname === "/")
				return new Response(
					'<!doctype html><html><head><link rel="stylesheet" href="/_assets/site.css"></head>' +
						'<body><a href="/blog">blog</a><script src="/app.js"></script>' +
						'<img style="background:url(/img/bg.png)" src="https://cdn.test/x.png">' +
						'<img srcset="/img/a.png 1x, //cdn.test/y.png 2x"></body></html>',
					{ headers: { "content-type": "text/html" } },
				);
			if (u.pathname === "/_assets/site.css")
				return new Response("body{background:url(/img/bg.png)}", {
					headers: { "content-type": "text/css" },
				});
			if (u.pathname === "/img/bg.png") return new Response("png", { headers: { "content-type": "image/png" } });
			if (u.pathname === "/app.js") return new Response("js", { headers: { "content-type": "application/javascript" } });
			if (u.pathname === "/blog") return new Response("blog", { headers: { "content-type": "text/html" } });
			return new Response("404", { status: 404 });
		},
	});
	servers.push(source);
	const url = `http://localhost:${source.port}/`;

	const result = await bundlePage(url, dir);
	expect(result.ok).toBe(true);
	if (!result.ok) return;

	const siteDir = join(dir, "public", "site");
	const html = await readFile(join(siteDir, "index.html"), "utf8");
	const css = await readFile(join(siteDir, "_assets", "site.css"), "utf8");

	expect(html).toContain('href="/site/_assets/site.css"');
	expect(html).toContain('href="/site/blog"');
	expect(html).toContain('src="/site/app.js"');
	expect(html).toContain('url(/site/img/bg.png)');
	expect(css).toContain("url(/site/img/bg.png)");
	expect(html).toContain('src="https://cdn.test/x.png"');
	expect(html).toContain("//cdn.test/y.png");
	expect(html).not.toMatch(/href="\/(?!site\/)/);
	expect(html).not.toMatch(/src="\/(?!site\/)/);

	// Bridge proof.
	const assets: Record<string, string> = {};
	for (const rel of walk(siteDir)) {
		assets[`/site/${rel}`] = await readFile(join(siteDir, rel), "utf8");
	}
	// binary files as text is fine for 200 checks; re-read as buffers for images
	for (const rel of walk(siteDir)) {
		const buf = await Bun.file(join(siteDir, rel)).arrayBuffer();
		assets[`/site/${rel}`] = new TextDecoder().decode(buf);
	}
	const bridge = startBridge({ handlers: [plugin], assets });
	bridges.push(bridge);
	const doc = await fetch(`${bridge.url}/site/index.html`);
	expect(doc.status).toBe(200);
	const cssRes = await fetch(`${bridge.url}/site/_assets/site.css`);
	expect(cssRes.status).toBe(200);
	const blogRes = await fetch(`${bridge.url}/site/blog`);
	expect(blogRes.status).toBe(200);
	const appRes = await fetch(`${bridge.url}/site/app.js`);
	expect(appRes.status).toBe(200);
	const bgRes = await fetch(`${bridge.url}/site/img/bg.png`);
	expect(bgRes.status).toBe(200);
});