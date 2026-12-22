/**
 * E2E for the `crust wrap` page, which no proof has ever loaded: `e2e-browser` drives a hand-written
 * fixture and `wrap-tabs.test.ts` proves the model with no DOM, so this runs the template's own
 * `index.html`, `style.css`, `tabs.js`, `chrome.js` and `app.js` in a real WKWebView with a stub
 * `window.crust`, and drives them by role and accessible name the way a person would.
 *
 * The app is the real runtime from a scratch project (`e2e-browser`'s launch shape); its window
 * loads the served page as `dev.url`, so no bridge serves it. The page posts one report back
 * through the app's own `main.ts`, whose `  page      report <json>` line is what `probe` matches.
 */

import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkReport } from "./browser/wrap-assert.ts";
import { captureWrapPage } from "./browser/wrap-capture.ts";
import { configSource, freePort, mainSource, pageHtml, readTemplate } from "./browser/wrap-page.ts";
import { reportOf } from "./browser/wrap-report.ts";
import {
	captureFrontmost,
	guardFocus,
	probe,
	restoreFocus,
	runCommand,
	survivorsOf,
	Verdict,
} from "./e2e-harness.ts";

const REPO = resolve(import.meta.dir, "..");
const RUNTIME = join(REPO, "src/runtime.ts");
const APP_TIMEOUT_MS = 30_000;
/** Where the capture run writes the chrome PNGs, so the design can be judged from the files. */
const CAPTURE_DIR =
	"/private/var/folders/mv/nj8xwzr10psf34t9m8dsxhwc0000gn/T/opencode";
const CAPTURE_DARK = `${CAPTURE_DIR}/wrap-chrome-dark.png`;
const CAPTURE_LIGHT = `${CAPTURE_DIR}/wrap-chrome-light.png`;

/** The pid the app printed, so the window's owner can be proven gone. */
function pidOf(stdout: string): number | undefined {
	const match = /^\s*page\s+pid\s+(\d+)\s*$/m.exec(stdout);
	return match ? Number(match[1]) : undefined;
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(`e2e-wrap-page: SKIP  the surface is macOS-only; running ${process.platform}`);
		return 1;
	}
	const verdict = new Verdict();
	const template = await readTemplate();
	const reportPort = await freePort();
	let reportUrl = "";
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/") {
				return new Response(pageHtml(template, reportUrl), {
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			const body = template.files.get(path);
			if (body === undefined) return new Response("not found", { status: 404 });
			const type = path.endsWith(".css")
				? "text/css; charset=utf-8"
				: "text/javascript; charset=utf-8";
			return new Response(body, { headers: { "content-type": type } });
		},
	});
	const origin = `http://127.0.0.1:${server.port}`;
	reportUrl = `http://127.0.0.1:${reportPort}/report`;
	const scratch = await mkdtemp(join(tmpdir(), "crust-e2e-wrap-"));
	const frontmost = guardFocus();
	try {
		await mkdir(join(scratch, "node_modules"), { recursive: true });
		await symlink(REPO, join(scratch, "node_modules", "crust"), "dir");
		const config = join(scratch, "crust.config.ts");
		const entry = join(scratch, "main.ts");
		await writeFile(config, configSource(origin, `land.jyz.e2e-wrap-${Date.now()}`), "utf8");
		await writeFile(entry, mainSource(reportPort), "utf8");

		const run = await probe({
			command: [process.execPath, RUNTIME, "--config", config, "--entry", entry],
			cwd: scratch,
			match: /page\s+report\s+\{/,
			timeoutMs: APP_TIMEOUT_MS,
		});
		if (run.matched === null) console.log(`${run.stdout}\n${run.stderr}`);
		checkReport(verdict, reportOf(run.stdout));

		// The template's own markup and stylesheet, so the removed chrome cannot creep back and the
		// bar cannot lose its tokens: the page files are what the scaffold copies verbatim.
		const gone = ["tablist", "new-tab", "address", "popup"];
		verdict.check(
			"no removed chrome ids",
			gone.every((id) => !template.body.includes(`id="${id}"`)),
			`ids still present: ${gone.filter((id) => template.body.includes(`id="${id}"`)).join(", ") || "none"}`,
		);
		const css = template.files.get("/style.css") ?? "";
		verdict.check(
			"bar tokens in two schemes",
			css.includes("--bar-bg") &&
				css.includes("prefers-color-scheme: light") &&
				css.includes("height: 28px"),
			`tokens ${css.includes("--bar-bg")}, light block ` +
				`${css.includes("prefers-color-scheme: light")}, 28px ${css.includes("height: 28px")}`,
		);

		const pid = pidOf(run.stdout);
		const alive =
			pid === undefined
				? "unknown"
				: (await runCommand(["ps", "-o", "pid=", "-p", String(pid)], REPO)).stdout.trim();
		const survivors = await survivorsOf(scratch);
		verdict.check(
			"window gone",
			pid !== undefined && alive === "" && survivors.length === 0,
			pid === undefined
				? "the app printed no pid"
				: `pid ${pid} ${alive === "" ? "is gone" : "is still alive"}; ` +
						`${survivors.length} process(es) matching the scratch app`,
		);
		verdict.check("done", run.matched !== null, run.matched ?? `no report; ended ${run.ended}`);

		// The launch is passive: whatever was frontmost before must still be frontmost.
		const now = await captureFrontmost();
		verdict.check(
			"focus unchanged",
			now?.name === frontmost?.name,
			`frontmost ${frontmost?.name ?? "unknown"} before, ${now?.name ?? "unknown"} after`,
		);

		// A stale frame from an earlier run must not stand in for this one.
		await rm(CAPTURE_DARK, { force: true });
		await rm(CAPTURE_LIGHT, { force: true });
		const capture = await captureWrapPage({
			template,
			runtime: RUNTIME,
			repo: REPO,
			capturePath: CAPTURE_DARK,
			lightPath: CAPTURE_LIGHT,
		});
		verdict.check("capture", capture.ok, capture.detail);
		console.log(`capture  ${capture.detail}`);
		for (const path of [CAPTURE_DARK, CAPTURE_LIGHT]) {
			const bytes = await Bun.file(path)
				.bytes()
				.catch(() => undefined);
			const head = bytes ? Buffer.from(bytes.subarray(0, 8)).toString("hex") : "";
			verdict.check(
				`frame ${path.endsWith("light.png") ? "light" : "dark"}`,
				capture.ok &&
					bytes !== undefined &&
					bytes.byteLength > 1000 &&
					head === "89504e470d0a1a0a",
				bytes === undefined ? `${path} is missing` : `${path} ${bytes.byteLength} bytes`,
			);
		}
	} finally {
		await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
		server.stop(true);
		await restoreFocus(frontmost, { activated: true });
		await Bun.sleep(400);
		const after = await captureFrontmost();
		console.log(
			`focus  restored ${frontmost?.name ?? "unknown"} (frontmost now ${after?.name ?? "unknown"})`,
		);
	}
	return verdict.report("e2e-wrap-page");
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-wrap-page: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
