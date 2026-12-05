/**
 * The first-click proof, with no focus theft: a wrapped page with one link is built and launched
 * with `testing: { activation: "none" }`, then the app posts a real mouse down/up at the link's
 * window coordinates through `-[NSWindow sendEvent:]`.
 *
 * The chrome page is left in place. The proof only appends one same-origin `<script src>` to it
 * and writes the driver as `public/driver.js`, so the driver runs in the chrome page, opens a
 * surface at the bundled page, and posts the click inside that surface's frame.
 *
 * The assertion is the surface's own URL before and after, plus the app page's URL unchanged, the
 * page's `document.hasFocus()` and the frontmost app read before and after. Nothing here raises a
 * window, moves the cursor or restores focus: if the click does not reach the surface, the run
 * reports what the surface's state said instead.
 */

import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { APP_JS, driverJs, pageHtml, STYLE_CSS } from "./browser/first-click-page";
import { captureFrontmost, runCommand, Verdict } from "./e2e-harness";
import { runLive } from "./wrap-offline-run";

const REPO = resolve(import.meta.dir, "..");
const CLI = join(REPO, "src/cli/index.ts");

const MAIN_TS = `import { app } from "crust";

console.log("MAIN_TS_LOADED CRUST_TEST=" + process.env.CRUST_TEST);
app.command("report", async (args) => {
	console.log("  page      report " + String((args && args.body) || ""));
	return "ok";
});
app.on("window-all-closed", () => app.quit());
await app.run();
`;

/** The one executable inside the built `.app`, whatever the bundle is named. */
async function binaryIn(app: string): Promise<string> {
	for (const entry of await readdir(join(app, "dist"))) {
		if (!entry.endsWith(".app")) continue;
		const candidate = join(app, "dist", entry, "Contents", "MacOS", "crust-app");
		if (await Bun.file(candidate).exists()) return candidate;
	}
	throw new Error("crust build produced no .app/Contents/MacOS/crust-app");
}

/** No capability gate (the bridge is open) and no activation at launch. */
function proofConfig(source: string): string {
	const open = source.replace(/security: \{[\s\S]*?\n\t\},/, "");
	return open.replace(
		"export default {",
		'export default {\n\t// The proof must not take the screen.\n\ttesting: { activation: "none" },',
	);
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(`e2e-first-click: SKIP  the surface is macOS-only, running ${process.platform}`);
		return 1;
	}
	const verdict = new Verdict();
	const frontmost = await captureFrontmost();
	const source = Bun.serve({
		hostname: "localhost",
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/")
				return new Response(pageHtml(), {
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			if (path === "/style.css")
				return new Response(STYLE_CSS, { headers: { "content-type": "text/css" } });
			if (path === "/app.js")
				return new Response(APP_JS, { headers: { "content-type": "text/javascript" } });
			return new Response("not found", { status: 404 });
		},
	});
	const scratch = await mkdtemp(join(tmpdir(), "crust-first-click-"));
	try {
		const made = await runCommand(
			[
				process.execPath,
				CLI,
				"wrap",
				`http://localhost:${source.port}/`,
				"--name",
				"firstclick",
				"--offline",
				"--dir",
				scratch,
			],
			REPO,
			{ timeoutMs: 60_000 },
		);
		verdict.check("wrap --offline", made.code === 0, `exit ${made.code}`);
		if (made.code !== 0) {
			console.log(made.stdout, made.stderr);
			return verdict.report("e2e-first-click");
		}
		const app = join(scratch, "firstclick");
		await writeFile(join(app, "main.ts"), MAIN_TS, "utf8");
		// Leave the chrome page in place. Only append the driver script to it.
		const chromeHtml = await readFile(join(app, "public", "index.html"), "utf8");
		const withDriver = chromeHtml.includes("</body>")
			? chromeHtml.replace("</body>", '<script src="/driver.js"></script></body>')
			: `${chromeHtml}<script src="/driver.js"></script>`;
		await writeFile(join(app, "public", "index.html"), withDriver, "utf8");
		await writeFile(join(app, "public", "driver.js"), driverJs(), "utf8");
		await writeFile(join(app, "crust.config.ts"), proofConfig(await readFile(join(app, "crust.config.ts"), "utf8")), "utf8");
		await mkdir(join(app, "node_modules"), { recursive: true });
		await symlink(REPO, join(app, "node_modules", "crust"), "dir");
		const built = await runCommand([process.execPath, CLI, "build", "--dir", app], REPO, {
			timeoutMs: 180_000,
		});
		verdict.check("build", built.code === 0, `exit ${built.code}`);
		if (built.code !== 0) {
			console.log(built.stdout, built.stderr);
			return verdict.report("e2e-first-click");
		}
		const binary = await binaryIn(app);
		const run = await runLive({
			command: ["/usr/bin/env", "CRUST_TEST=1", binary],
			cwd: "/",
			match: /window\s+main\s+created/,
			timeoutMs: 60_000,
			during: async () => {
				await Bun.sleep(5000);
			},
		});
		const afterFrontmost = await captureFrontmost();
		const reports = run.stdout.split("\n").filter((entry) => /page\s+report\s+\{/.test(entry));
		const line = reports.at(-1);
		let report: Record<string, unknown> = {};
		if (line !== undefined) {
			try {
				report = JSON.parse(line.slice(line.indexOf("{"))) as Record<string, unknown>;
			} catch {
				// The assertions below read an empty report as a failure.
			}
		}
		const clickResult = (report.clickResult ?? {}) as Record<string, unknown>;
		const keyResult = (report.keyResult ?? {}) as Record<string, unknown>;
		const before = (report.before ?? {}) as Record<string, unknown>;
		const after = (report.after ?? {}) as Record<string, unknown>;
		const pageHasFocusBefore = report.pageHasFocusBefore;
		const pageHasFocusAfter = report.pageHasFocusAfter;
		const pageBefore = report.pageBefore;
		const pageAfter = report.pageAfter;
		verdict.check(
			"click reached the surface",
			clickResult.ok === true,
			clickResult.ok === true
				? "the command answered ok"
				: `answer ${JSON.stringify(clickResult)}`,
		);
		verdict.check(
			"window became key",
			keyResult.isKey === true,
			`wasKey=${String(keyResult.wasKey)} isKey=${String(keyResult.isKey)}`,
		);
		verdict.check(
			"surface navigated",
			after.url !== undefined && after.url !== before.url,
			`before ${String(before.url)} after ${String(after.url)} (clickResult.changed=${String(clickResult.changed)}, hitView=${String(clickResult.hitView)}, hitIsTarget=${String(clickResult.hitIsTarget)})`,
		);
		verdict.check(
			"app page URL unchanged",
			pageBefore !== undefined && pageBefore === pageAfter,
			`before ${String(pageBefore)} after ${String(pageAfter)}`,
		);
		verdict.check(
			"document.hasFocus untouched",
			pageHasFocusBefore === pageHasFocusAfter,
			`before ${String(pageHasFocusBefore)} after ${String(pageHasFocusAfter)}`,
		);
		verdict.check(
			"frontmost unchanged",
			afterFrontmost?.name === frontmost?.name,
			`${frontmost?.name ?? "unknown"} -> ${afterFrontmost?.name ?? "unknown"}`,
		);
		if (line === undefined || report.stage !== "answer") {
			console.log(run.stdout);
			console.log(reports.join("\n"));
			console.log(run.stderr);
		}
	} finally {
		source.stop(true);
		await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
	}
	return verdict.report("e2e-first-click");
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-first-click: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}