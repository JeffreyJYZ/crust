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
import { captureDriver } from "./wrap-capture-driver.ts";
import { pageHtml } from "./wrap-page.ts";
import type { Template } from "./wrap-template.ts";

const APP_TIMEOUT_MS = 30_000;

export interface CaptureResult {
	ok: boolean;
	detail: string;
}

export interface CaptureOptions {
	template: Template;
	runtime: string;
	repo: string;
	capturePath: string;
}

/** Launch the capture app, write the PNG, and prove the launch took nothing. */
export async function captureWrapPage(options: CaptureOptions): Promise<CaptureResult> {
	const { template, runtime, repo, capturePath } = options;
	const scratch = await mkdtemp(join(tmpdir(), "crust-wrap-capture-"));
	const frontmost = await captureFrontmost();
	try {
		await mkdir(join(scratch, "node_modules"), { recursive: true });
		await mkdir(join(scratch, "public"), { recursive: true });
		await symlink(repo, join(scratch, "node_modules", "crust"), "dir");
		await writeFile(
			join(scratch, "crust.config.ts"),
			captureConfigSource(`land.jyz.wrap-capture-${Date.now()}`),
			"utf8",
		);
		await writeFile(join(scratch, "main.ts"), plainMainSource(capturePath), "utf8");
		await writeFile(
			join(scratch, "public", "index.html"),
			pageHtml(template, "", captureDriver()),
			"utf8",
		);
		for (const [path, body] of template.files) {
			if (path === "/") continue;
			await writeFile(join(scratch, "public", path.slice(1)), body, "utf8");
		}

		const run = await probe({
			command: [process.execPath, runtime, "--config", join(scratch, "crust.config.ts"), "--entry", join(scratch, "main.ts")],
			cwd: scratch,
			match: /page\s+capture/,
			timeoutMs: APP_TIMEOUT_MS,
		});
		const line = run.stdout
			.split("\n")
			.map((entry) => entry.trim())
			.find((entry) => /^page\s+capture/.test(entry));
		const survivors = await survivorsOf(scratch);
		const after = await captureFrontmost();
		const same = after?.name === frontmost?.name;
		if (!same) await restoreFocus(frontmost);
		const ok = run.matched !== null && survivors.length === 0 && same;
		const detail =
			`capture ${line ?? "no line; ended " + run.ended}; ` +
			`survivors ${survivors.length}; frontmost ${frontmost?.name ?? "unknown"} ` +
			`${same ? "unchanged" : "changed to " + (after ?? "unknown")}` +
			(line === undefined ? `; app said: ${run.stdout.trim()}\n${run.stderr.trim()}` : "");
		return { ok, detail };
	} finally {
		await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
	}
}