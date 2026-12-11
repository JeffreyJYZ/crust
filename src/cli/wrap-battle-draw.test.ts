/**
 * The neal.fun `battle-draw` shape, end to end, as a local fixture. The real site answers a
 * Cloudflare managed challenge (`403`, `cf-mitigated: challenge`) to every non-browser client, so no
 * test can fetch it; this reproduces the shape that broke the bundler: a document at `/battle-draw`
 * whose script asks the bridge root for `/_nuxt/app.js` at runtime, plus an image under `/favicons/`.
 * The measured defect wrote every asset under `public/site/`, so that request resolved to nothing.
 *
 * `crust wrap` runs as the real command in an empty cwd, so the scaffold lands in that directory.
 * The disk assertions cover placement and the generated config; the darwin-only half builds the
 * scaffold and reads the same path from the running app's own origin.
 */

import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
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
import { binaryFor, get, listenPorts, pidsForBinary } from "./wrap-offline-procs.ts";

const REPO = resolve(import.meta.dir, "..", "..");
const CLI = join(REPO, "src/cli/index.ts");

/** The runtime asset's body, so a 200 from the wrong file cannot pass. */
const RUNTIME = "window.__BATTLE_DRAW__=1;";
const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg"/>';

/** The document a Nuxt-shaped SPA serves: a script ref the bundler sees, and the runtime fetch. */
const DOCUMENT =
	"<!doctype html><html><head><title>battle-draw</title>" +
	'<link rel="icon" href="/favicons/battle-draw.svg">' +
	'<script src="/_nuxt/app.js"></script></head><body>' +
	'<script>fetch("/_nuxt/app.js");</script></body></html>';

const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** The fixture: one document at `/battle-draw`, its runtime script, and its favicon. */
function serve(): ReturnType<typeof Bun.serve> {
	const files: Record<string, [string, string]> = {
		"/_nuxt/app.js": [RUNTIME, "application/javascript"],
		"/favicons/battle-draw.svg": [FAVICON, "image/svg+xml"],
	};
	const server = Bun.serve({
		port: 0,
		hostname: "localhost",
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/battle-draw") {
				return new Response(DOCUMENT, {
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			const file = files[path];
			if (file === undefined) return new Response("404", { status: 404 });
			return new Response(file[0], { headers: { "content-type": file[1] } });
		},
	});
	servers.push(server);
	return server;
}

/**
 * Scaffold through the real command, from an empty directory and with neither `--dir` nor `--name`,
 * so `wrapTarget`'s empty-cwd rule is the thing under test. The fixture is stopped before this
 * returns, so every later byte can only come from the bundle.
 */
async function scaffold(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-wrap-battle-draw-"));
	scratch.push(dir);
	const source = serve();
	const made = await runCommand(
		[process.execPath, CLI, "wrap", `http://localhost:${source.port}/battle-draw`, "--offline"],
		dir,
		{ timeoutMs: 60_000 },
	);
	source.stop(true);
	const at = servers.indexOf(source);
	if (at !== -1) servers.splice(at, 1);
	expect([made.code, made.ended]).toEqual([0, "exit"]);
	return dir;
}

test("an empty cwd becomes the app, with the runtime asset at the bridge root", async () => {
	const dir = await scaffold();

	// The scaffold landed in the cwd itself, not in a `localhost/` subdirectory.
	expect(await Bun.file(join(dir, "package.json")).exists()).toBe(true);
	expect(await Bun.file(join(dir, "localhost", "package.json")).exists()).toBe(false);

	const entry = join(dir, "public/site/battle-draw/index.html");
	expect(await Bun.file(entry).exists()).toBe(true);
	// The document keeps its root-absolute references, which is what a runtime fetch resolves.
	const html = await Bun.file(entry).text();
	expect(html).toContain('src="/_nuxt/app.js"');
	expect(html).not.toContain("/site/_nuxt/");

	// The runtime asset is mirrored at the bridge root, never beside the document.
	expect(await Bun.file(join(dir, "public/_nuxt/app.js")).text()).toBe(RUNTIME);
	expect(await Bun.file(join(dir, "public/favicons/battle-draw.svg")).exists()).toBe(true);
	expect(await Bun.file(join(dir, "public/site/_nuxt/app.js")).exists()).toBe(false);

	// Offline names the app's own origin, never the fixture's.
	const config = await Bun.file(join(dir, "crust.config.ts")).text();
	expect(config).toContain('origins: ["self"]');
});

test.skipIf(process.platform !== "darwin")(
	"the built app answers /_nuxt/app.js from its own origin",
	async () => {
		const dir = await scaffold();
		const configPath = join(dir, "crust.config.ts");
		// Non-activating, and a per-run id: the single-instance lock is keyed on it, so another
		// crust app running here cannot take this launch and starve the probe.
		const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
		const config = await Bun.file(configPath).text();
		await Bun.write(
			configPath,
			config
				.replace("export default {", 'export default {\n\ttesting: { activation: "none" },')
				.replace(
					/app: \{ id: "([^"]+)"/,
					(_match, id: string) => `app: { id: "${id}-${suffix}"`,
				),
		);
		await mkdir(join(dir, "node_modules"), { recursive: true });
		await symlink(REPO, join(dir, "node_modules", "crust"), "dir");

		const built = await runCommand([process.execPath, CLI, "build", "--dir", dir], REPO, {
			timeoutMs: 180_000,
		});
		expect([built.code, built.ended]).toEqual([0, "exit"]);
		const binary = binaryFor(dir, "battle-draw");
		expect(await Bun.file(binary).exists()).toBe(true);

		const before = await survivorsOf(dir);
		let entryStatus = 0;
		let runtimeStatus = 0;
		let runtimeBody = "";
		// Read from each launched pid's own activation state while it is alive: never the desktop's
		// frontmost name, which any app switch moves.
		let observed: ObservedActivation[] = [];
		const run = await runLive({
			command: [binary],
			// A launched app's directory is never the project, where `public/site` would answer.
			cwd: "/",
			match: /window\s+open/,
			timeoutMs: 10_000,
			during: async () => {
				// Bounded wait: a pid that just started has no running application yet.
				observed = await Promise.all(
					pidsForBinary(binary).map((pid) => settleActivePid(pid)),
				);
				for (const port of listenPorts(binary)) {
					try {
						const page = await get(port, "/site/battle-draw/index.html");
						if (page.status !== 200 || !page.text.includes("battle-draw")) continue;
						entryStatus = page.status;
						const asset = await get(port, "/_nuxt/app.js");
						runtimeStatus = asset.status;
						runtimeBody = asset.text;
						break;
					} catch {
						// Not the bridge; try the next listener.
					}
				}
			},
		});
		const after = await survivorsOf(dir);

		if (run.matched === null) {
			console.log(`built app never reached ready; ended ${run.ended}`);
			console.log(run.stdout);
			console.log(run.stderr);
		}
		expect([before.length, run.matched === null, after.length]).toEqual([0, false, 0]);
		expect(entryStatus).toBe(200);
		// The runtime path the fixture's script asks for, served from the app's own origin.
		expect([runtimeStatus, runtimeBody]).toEqual([200, RUNTIME]);
		// `testing.activation: "none"` means every pid of this build answered inactive, and the
		// check fails on `true` or on `undefined`, so a launch that activated cannot slip through.
		expect(observed.length).toBeGreaterThan(0);
		expect(inactiveVerdict(observed)).toBeNull();
	},
	240_000,
);
