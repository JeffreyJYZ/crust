/**
 * The capture run: a second scratch app, launched without `dev.url`, so the bridge serves the
 * template's page and the real `window.crust` is in it. The page takes `window.capture` of the
 * `main` window and posts the PNG to the runner, which writes it to `capturePath`.
 *
 * The launch is passive (`testing.activation: "none"`), and this proves it: the frontmost app
 * before the launch must be the frontmost app afterwards. `orderFrontRegardless` still puts the
 * window on screen, which is what keeps the page's timers at a sane rate and the capture a
 * picture of the chrome rather than a flat frame.
 */

import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { captureFrontmost, probe, restoreFocus, survivorsOf } from "../e2e-harness.ts";
import { captureConfigSource, plainMainSource } from "./wrap-app.ts";
import { composeWindow } from "./wrap-compose.ts";
import { captureDriver } from "./wrap-capture-driver.ts";
import { capturePageHtml, secondPageHtml } from "./wrap-capture-page.ts";
import { pageHtmlReal } from "./wrap-page.ts";
import { withUrl, type Template } from "./wrap-template.ts";

const APP_TIMEOUT_MS = 30_000;

export interface CaptureResult {
	ok: boolean;
	detail: string;
}

export interface CaptureOptions {
	template: Template;
	runtime: string;
	repo: string;
	/** The dark-scheme PNG: the design's first frame. */
	capturePath: string;
	/** The light-scheme PNG: the same window, same structure, its own tokens. */
	lightPath: string;
}

/** Launch the capture app, write both PNGs, and prove the launch took nothing. */
export async function captureWrapPage(options: CaptureOptions): Promise<CaptureResult> {
	const { template, runtime, repo, capturePath, lightPath } = options;
	const scratch = await mkdtemp(join(tmpdir(), "crust-wrap-capture-"));
	const frontmost = await captureFrontmost();
	// The surface's content: a real document on a local origin, so the frame is a bar over a page.
	const site = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			const html = path === "/second" ? secondPageHtml("Second page") : capturePageHtml("Demo page");
			return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});
	const origin = `http://127.0.0.1:${site.port}`;
	const aimed = withUrl(template, `${origin}/`);
	const shots = join(scratch, "captures");
	try {
		await mkdir(join(scratch, "node_modules"), { recursive: true });
		await mkdir(join(scratch, "public"), { recursive: true });
		await mkdir(shots, { recursive: true });
		await symlink(repo, join(scratch, "node_modules", "crust"), "dir");
		await writeFile(
			join(scratch, "crust.config.ts"),
			captureConfigSource(`land.jyz.wrap-capture-${Date.now()}`, origin),
			"utf8",
		);
		await writeFile(join(scratch, "main.ts"), plainMainSource(shots), "utf8");
		await writeFile(
			join(scratch, "public", "index.html"),
			pageHtmlReal(aimed, captureDriver()),
			"utf8",
		);
		for (const [path, body] of aimed.files) {
			if (path === "/") continue;
			await writeFile(join(scratch, "public", path.slice(1)), body, "utf8");
		}

		const run = await probe({
			command: [process.execPath, runtime, "--config", join(scratch, "crust.config.ts"), "--entry", join(scratch, "main.ts")],
			cwd: scratch,
			match: /page\s+capture\s+dark\s+surface\s+\d+/,
			timeoutMs: APP_TIMEOUT_MS,
		});
		const lines = run.stdout
			.split("\n")
			.map((entry) => entry.trim())
			.filter((entry) => /^page\s+capture\s+(dark|light)\s+(chrome|surface)\s+\d+/.test(entry));
		const survivors = await survivorsOf(scratch);
		const after = await captureFrontmost();
		const same = after?.name === frontmost?.name;
		if (!same) await restoreFocus(frontmost, { activated: false });
		// Both pictures per scheme, composited into the one frame a person sees.
		const composed: string[] = [];
		for (const [scheme, target] of [
			["dark", capturePath],
			["light", lightPath],
		] as const) {
			const chrome = await Bun.file(join(shots, `${scheme}-chrome.png`))
				.bytes()
				.catch(() => undefined);
			const surface = await Bun.file(join(shots, `${scheme}-surface.png`))
				.bytes()
				.catch(() => undefined);
			if (chrome === undefined || surface === undefined) continue;
			const frame = composeWindow(chrome, surface);
			await Bun.write(target, frame);
			composed.push(`${scheme} ${frame.byteLength}`);
		}
		const ok =
			run.matched !== null &&
			lines.length === 4 &&
			composed.length === 2 &&
			survivors.length === 0 &&
			same;
		const detail =
			`capture ${lines.join("; ") || "no line; ended " + run.ended}; ` +
			`frames ${composed.join(", ") || "none"}; ` +
			`survivors ${survivors.length}; frontmost ${frontmost?.name ?? "unknown"} ` +
			`${same ? "unchanged" : "changed to " + (after ?? "unknown")}` +
			(ok ? "" : `; app said: ${run.stdout.trim()}\n${run.stderr.trim()}`);
		return { ok, detail };
	} finally {
		site.stop(true);
		await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
	}
}