/**
 * The offline proof `crust wrap --offline` needs, and the shape the last defect hid behind: a
 * scaffold that built, type-checked, and loaded nothing.
 *
 * So the source server is a real `Bun.serve` that is **stopped** before the scaffolded app starts.
 * If the bundle server still answers with the bundled page's own marker, those bytes came from
 * `public/site/` and nowhere else. A test that left the source running would prove the opposite.
 *
 * The read is the surface URL the scaffold wrote, fetched from the bundle server the app itself
 * started, while the app is alive. It is legal without activation because the scratch config sets
 * `testing.activation: "none"` — that mode never activates at launch, so the run cannot steal the
 * screen. `captureFrontmost()` before and after is the assertion that it did not.
 */

import { mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, expect, test } from "bun:test";
import { captureFrontmost, restoreFocus, runCommand, survivorsOf } from "../../scripts/e2e-harness.ts";
import { runLive } from "../../scripts/wrap-offline-run.ts";

const REPO = resolve(import.meta.dir, "..", "..");
const CLI = join(REPO, "src/cli/index.ts");
const RUNTIME = join(REPO, "src/runtime.ts");

/** The marker only the bundled copy carries. */
const MARKER = "crust-offline-marker-8241";

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A page with one same-origin script, one stylesheet, and one cross-origin image. */
function pageHtml(): string {
	return (
		`<!doctype html><html><head><title>${MARKER}</title>` +
		`<link rel="stylesheet" href="/style.css">` +
		`</head><body><script src="/app.js"></script>` +
		`<img src="https://elsewhere.invalid/x.png"></body></html>`
	);
}

test.skipIf(process.platform !== "darwin")(
	"an offline bundle loads with the source server stopped",
	async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-offline-"));
		scratch.push(dir);
		const frontmost = await captureFrontmost();
		try {
			// The source. Stopped below, before the app starts: that is the whole proof.
			const source = Bun.serve({
				port: 0,
				hostname: "localhost",
				fetch: () =>
					new Response(pageHtml(), { headers: { "content-type": "text/html; charset=utf-8" } }),
			});
			servers.push(source);
			const sourceUrl = `http://localhost:${source.port}/`;

			const made = await runCommand(
				[process.execPath, CLI, "wrap", sourceUrl, "--name", "offline", "--offline", "--dir", dir],
				REPO,
				{ timeoutMs: 60_000 },
			);
			expect([made.code, made.ended]).toEqual([0, "exit"]);

			const app = join(dir, "offline");
			// The bundle is on disk, at the paths the page named.
			for (const file of ["index.html", "app.js", "style.css"]) {
				expect([file, await Bun.file(join(app, "public/site", file)).exists()]).toEqual([file, true]);
			}
			// The cross-origin image is reported, not silently dropped.
			expect(made.stdout).toContain("cross-origin, not bundled");

			// The source is gone. Nothing can answer for it now.
			source.stop(true);
			servers.splice(servers.indexOf(source), 1);
			await expect(fetch(`${sourceUrl}app.js`)).rejects.toThrow();

			// The config names the loopback bundle origin, never the source URL.
			const config = await readFile(join(app, "crust.config.ts"), "utf8");
			expect(config).not.toContain(`localhost:${source.port}`);
			const origin = /origins: \["(http:\/\/localhost:\d+)"\]/.exec(config)?.[1];
			expect(origin).toBeDefined();

			// The scratch app never activates: `testing.activation: "none"` is the mechanism.
			await Bun.write(
				join(app, "crust.config.ts"),
				config.replace("export default {", 'export default {\n\t// The proof must not take the screen.\n\ttesting: { activation: "none" },'),
			);

			await mkdir(join(app, "node_modules"), { recursive: true });
			await symlink(REPO, join(app, "node_modules", "crust"), "dir");

			const before = await survivorsOf(dir);
			let surface = "";
			let escape = 0;
			const run = await runLive({
				command: [
					process.execPath,
					RUNTIME,
					"--config",
					join(app, "crust.config.ts"),
					"--entry",
					join(app, "main.ts"),
				],
				cwd: app,
				match: /window\s+open/,
				timeoutMs: 25_000,
				during: async () => {
					// The surface's own origin, answered by the bundle server the app started.
					const answer = await fetch(`${origin}/index.html`);
					surface = await answer.text();
					// A traversal request to that same server is refused.
					escape = (await fetch(`${origin}/..%2f..%2fcrust.config.ts`)).status;
				},
			});
			const after = await survivorsOf(dir);
			// The run must not have taken the screen: `testing.activation: "none"` is the mechanism.
			const afterFrontmost = await captureFrontmost();

			if (run.matched === null) {
				console.log(`scaffolded entry never reached ready; ended ${run.ended}`);
				console.log(run.stdout);
				console.log(run.stderr);
			}
			expect([before.length, run.matched === null, after.length]).toEqual([0, false, 0]);
			expect(run.ended).toBe("match");
			// The surface reports the bundled page, with the source stopped.
			expect(surface).toContain(MARKER);
			expect(escape).toBe(403);
			// The proof never took the screen.
			expect(afterFrontmost).toEqual(frontmost);
		} finally {
			await restoreFocus(frontmost);
		}
	},
	60_000,
);

test("a non-HTML response refuses the scaffold", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-offline-"));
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
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-offline-"));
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