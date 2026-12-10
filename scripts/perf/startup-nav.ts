/**
 * Server-side split of the first navigation: how much of "app ready to navigate" to "document
 * served" is the bridge's own work, and how much is WebKit's loader.
 *
 * The bridge is built exactly the way a compiled app builds it: the frontend tree goes in as
 * `assets`, the document as the shimmed `indexHtml`, and the URL comes from `windowUrl`, so the
 * measured request is the one the first `loadRequest` issues. Every mode is timed over the same
 * loopback server the app talks to, and `assembly` times `documentResponse` alone, so the HTTP
 * layer, the gate and the document build can be attributed separately.
 *
 * Run from the repo root:
 *   bun scripts/perf/startup-nav.ts measure --label before
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { windowUrl } from "../../src/app-windows.ts";
import { bootstrapSource } from "../../src/bridge/client/bootstrap.ts";
import { injectBootstrap } from "../../src/bridge/server/assets.ts";
import { HOST } from "../../src/bridge/server/cors.ts";
import { defaultCsp, nonceSource, stampInlineScripts } from "../../src/bridge/server/csp.ts";
import { documentResponse } from "../../src/bridge/server/document-response.ts";
import { startBridge } from "../../src/bridge/server.ts";
import { definePlugin } from "../../src/plugins/define.ts";
import { injectShim } from "../../src/runtime-shim.ts";
import { bench, type Summary } from "./startup-nav-bench.ts";

const root = resolve(import.meta.dir, "../..");
const outDir = join(root, "docs/reviews/perf/startup-nav");
const template = join(root, "templates/default/public");

async function measure(label: string): Promise<void> {
	if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(label)) throw new Error(`bad label ${label}`);
	const html = injectShim(
		readFileSync(join(template, "index.html"), "utf8").replaceAll("{{name_html}}", "bench"),
	);
	const assets = {
		"/index.html": html,
		"/style.css": readFileSync(join(template, "style.css"), "utf8"),
		"/app.js": readFileSync(join(template, "app.js"), "utf8"),
	};
	const options = {
		handlers: [definePlugin({ name: "bench", commands: { ping: () => "pong" } })],
		assets,
		indexHtml: html,
	};
	const bridge = startBridge(options);
	// What openWindows loads: the window URL already carries its own document token, no redirect.
	const documentUrl = windowUrl({ label: "main", url: "/" }, undefined, {
		...bridge,
		token: bridge.mintPageToken("main"),
	});
	const seedUrl = windowUrl({ label: "main", url: "/" }, undefined, bridge);
	const cold = { headers: { connection: "close" } };
	const get = (url: string, init?: RequestInit) => async (): Promise<void> => {
		const response = await fetch(url, init);
		await response.arrayBuffer();
	};
	const entries: Summary[] = [];
	// The assembly's own stages, so a cut can name which copy it removed.
	const nonce = nonceSource();
	const snippet = bootstrapSource({ baseUrl: "", port: bridge.port, window: "main" });
	const stamped = stampInlineScripts(html, nonce);
	try {
		entries.push(await bench("document", get(documentUrl)));
		entries.push(await bench("document-cold", get(documentUrl, cold)));
		entries.push(await bench("seed-redirect", get(seedUrl, { redirect: "manual" })));
		entries.push(await bench("seed-navigate", get(seedUrl)));
		entries.push(await bench("asset", get(`${bridge.url}/app.js`)));
		entries.push(await bench("miss", get(`${bridge.url}/missing.txt`)));
		entries.push(
			await bench(
				"assembly",
				async () => {
					const response = await documentResponse({
						options,
						csp: undefined,
						port: bridge.port,
						windowLabel: "main",
					});
					await response.text();
				},
				30,
				100,
			),
		);
		entries.push(await bench("stage-nonce", async () => nonceSource(), 30, 1000));
		entries.push(
			await bench(
				"stage-bootstrap",
				async () => bootstrapSource({ baseUrl: "", port: bridge.port, window: "main" }),
				30,
				1000,
			),
		);
		entries.push(await bench("stage-stamp", async () => stampInlineScripts(html, nonce), 30, 1000));
		entries.push(
			await bench("stage-inject", async () => injectBootstrap(stamped, snippet, nonce), 30, 1000),
		);
		entries.push(await bench("stage-csp", async () => defaultCsp(nonce), 30, 1000));
	} finally {
		await bridge.stop();
	}
	const report = {
		label,
		at: new Date().toISOString(),
		documentBytes: Buffer.byteLength(html),
		servedBytes: Buffer.byteLength(injectBootstrap(stamped, snippet, nonce)),
		host: HOST,
		entries,
	};
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, `${label}.json`), `${JSON.stringify(report, null, "\t")}\n`);
	for (const entry of entries) {
		console.log(
			`${entry.name.padEnd(14)} p50 ${entry.p50.toFixed(3)} ms  p95 ${entry.p95.toFixed(3)}  min ${entry.min.toFixed(3)}  max ${entry.max.toFixed(3)}`,
		);
	}
	console.log(`document        ${report.documentBytes} bytes`);
}

const cli = cac("startup-nav");
cli.command("measure", "time the bridge's answer to the first navigation")
	.option("--label <label>", "name of the JSON report")
	.action(async (opts: { label?: string }) => {
		await measure(opts.label ?? "run");
	});
cli.help();
cli.parse();
