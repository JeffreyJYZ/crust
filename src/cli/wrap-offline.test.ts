/**
 * The offline proof `crust wrap --offline` needs, and the shape the last defect hid behind: a
 * scaffold that built, type-checked, and loaded nothing.
 *
 * The source server is a real `Bun.serve` that is **stopped** before the scaffolded app starts, so
 * bytes carrying the bundled page's own marker can only have come from the embedded `public/site/`.
 * The app is `crust build`-compiled and launched from `/`, so a `process.cwd()` read cannot answer;
 * the read is `/site/index.html` at the app's own origin (`browser.origins: ["self"]`), fetched
 * while the app is alive. `testing.activation: "none"` keeps the run from taking the screen, and
 * each launched pid's own `NSRunningApplication` activation state is the assertion that it did not.
 */

import { mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { get as httpGet } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, expect, test } from "bun:test";
import { runCommand, survivorsOf } from "../../scripts/e2e-harness.ts";
import { runLive } from "../../scripts/wrap-offline-run.ts";
import {
	type ObservedActivation,
	inactiveVerdict,
	settleActivePid,
} from "../platform/darwin/activation-state.ts";
import { binaryFor, get, listenPorts, pageHtml, pidsForBinary } from "./wrap-offline-procs.ts";

const REPO = resolve(import.meta.dir, "..", "..");
const CLI = join(REPO, "src/cli/index.ts");

/** The marker only the bundled copy carries. */
const MARKER = "crust-offline-marker-8241";

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

test.skipIf(process.platform !== "darwin")(
	"a built offline app serves the bundle from its own origin, launched from /",
	async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-offline-"));
		scratch.push(dir);
		// The source. Stopped below, before the app starts: that is the whole proof.
		const source = Bun.serve({
			port: 0,
			hostname: "localhost",
			fetch: () =>
				new Response(pageHtml(MARKER), {
					headers: { "content-type": "text/html; charset=utf-8" },
				}),
		});
		servers.push(source);
		const sourceUrl = `http://localhost:${source.port}/`;

		const made = await runCommand(
			[
				process.execPath,
				CLI,
				"wrap",
				sourceUrl,
				"--name",
				"offline",
				"--offline",
				"--dir",
				dir,
			],
			REPO,
			{ timeoutMs: 60_000 },
		);
		expect([made.code, made.ended]).toEqual([0, "exit"]);

		const app = join(dir, "offline");
		// The document stays under `public/site/`; a root-absolute asset lands at the bridge root,
		// which is where the served page asks for it.
		expect(await Bun.file(join(app, "public/site/index.html")).exists()).toBe(true);
		for (const file of ["page.js", "page.css"]) {
			expect([file, await Bun.file(join(app, "public", file)).exists()]).toEqual([
				file,
				true,
			]);
		}
		// The cross-origin image is reported, not silently dropped.
		expect(made.stdout).toContain("cross-origin, not bundled");

		// The source is gone. Nothing can answer for it now.
		source.stop(true);
		servers.splice(servers.indexOf(source), 1);
		await expect(fetch(`${sourceUrl}app.js`)).rejects.toThrow();

		// Offline names the app's own origin, never a fixed port or the source URL.
		const config = await readFile(join(app, "crust.config.ts"), "utf8");
		expect(config).not.toContain(`localhost:${source.port}`);
		expect(config).toContain('origins: ["self"]');

		// The scratch app never activates: `testing.activation: "none"` is the mechanism.
		await Bun.write(
			join(app, "crust.config.ts"),
			config.replace(
				"export default {",
				'export default {\n\t// The proof must not take the screen.\n\ttesting: { activation: "none" },',
			),
		);

		await mkdir(join(app, "node_modules"), { recursive: true });
		await symlink(REPO, join(app, "node_modules", "crust"), "dir");

		// Compile the scaffold. `crust build` embeds `public/`, the bundle included, so the
		// binary needs no project directory, and the app's own origin serves it.
		const built = await runCommand([process.execPath, CLI, "build", "--dir", app], REPO, {
			timeoutMs: 180_000,
		});
		expect([built.code, built.ended]).toEqual([0, "exit"]);
		const binary = binaryFor(app);
		expect(await Bun.file(binary).exists()).toBe(true);
		// The build's own line that says the asset table came from `public/`.
		expect(built.stdout).toMatch(/assets\s+\d+ files? from public\//);

		const before = await survivorsOf(app);
		let surface = "";
		let documentStatus = 0;
		let escape = 0;
		// Each launched pid's own activation state, read while it is alive: never the desktop's
		// frontmost name, which any app switch moves.
		let observed: ObservedActivation[] = [];
		const run = await runLive({
			// cwd `/`: a launched app's directory, never the project. A `process.cwd()` read
			// of `public/site` cannot answer from here.
			command: [binary],
			cwd: "/",
			match: /window\s+open/,
			timeoutMs: 10_000,
			during: async () => {
				// Bounded wait: a pid that just started has no running application yet.
				observed = await Promise.all(
					pidsForBinary(binary).map((pid) => settleActivePid(pid)),
				);
				// The app re-runs itself as the crash guard, so more than one pid matches and the
				// guard holds no HTTP listener: try each port until the bridge answers.
				const ports = listenPorts(binary);
				expect(ports.length).toBeGreaterThan(0);
				for (const port of ports) {
					try {
						const answer = await get(port, "/site/index.html");
						if (answer.status !== 200 || !answer.text.includes(MARKER)) continue;
						surface = answer.text;
						// The app document needs the token, even from the self origin.
						documentStatus = (await get(port, "/index.html")).status;
						// A traversal request to that same origin is refused.
						escape = (await get(port, "/..%2f..%2fcrust.config.ts")).status;
						break;
					} catch {
						// Not the bridge; try the next listener.
					}
				}
			},
		});
		const after = await survivorsOf(app);

		if (run.matched === null) {
			console.log(`built app never reached ready; ended ${run.ended}`);
			console.log(run.stdout);
			console.log(run.stderr);
		}
		expect([before.length, run.matched === null, after.length]).toEqual([0, false, 0]);
		expect(run.ended).toBe("match");
		// The embedded bundle is served from the app's own origin, with cwd = /.
		expect(surface).toContain(MARKER);
		// The app document stays token-gated: `"self"` does not expose it.
		expect(documentStatus).toBe(401);
		expect(escape).toBe(400);
		// The launch stayed inactive, proven by the app's own state for its pid: `true` or an
		// `undefined` answer fails, so a launch that activated cannot pass on a quiet desktop.
		expect(observed.length).toBeGreaterThan(0);
		expect(inactiveVerdict(observed)).toBeNull();
	},
	240_000,
);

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
