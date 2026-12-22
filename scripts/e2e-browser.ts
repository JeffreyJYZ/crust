/**
 * E2E for `crust:browser` on macOS: a real second WKWebView inside a real window, a local
 * `Bun.serve` page it loads, and the app's own page driving the plugin as an app would.
 *
 * The facts proved here and nowhere else: `state` reads the remote document's title; a tab is a
 * surface placed by `insets`, so a taller header shrinks it and a window resize moves it with no
 * page work; `update visible` hides and shows a surface without rebuilding it; a closed label
 * answers `not-found`; an origin outside `browser.origins` is refused by name; `window.open`
 * creates no second webview and its URL reaches the opener; and the capture denial stops
 * `getUserMedia` before it can raise TCC (the remote page reports it by title).
 *
 * The app is launched as the runtime itself, from the scratch project in `browser/fixture.ts`, so
 * nothing is built and the code under test is the checkout.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { guardFocus, probe, restoreFocus, Verdict } from "./e2e-harness.ts";
import {
	configSource,
	MAIN_SOURCE,
	pageSource,
	POPUP_PAGE,
	REMOTE_PAGE,
} from "./browser/fixture.ts";

const REPO = resolve(import.meta.dir, "..");
const RUNTIME = join(REPO, "src/runtime.ts");
const APP_TIMEOUT_MS = 30_000;
/** Points the window was narrowed by; the page and the surface must both lose that width. */
const NARROWER = 160;
/** How much taller the re-applied header is: the strip wrapping to a second row. */
const TALLER = 44;

/** The value a page-reported line carries after its tag: `page  capture first 60000` → `60000`. */
function value(stdout: string, tag: string): string | undefined {
	const prefix = `${tag} `;
	const line = stdout
		.split("\n")
		.map((entry) => entry.replace(/^\s*page\s+/, ""))
		.find((entry) => entry.startsWith(prefix));
	return line?.slice(prefix.length).trim();
}

/** `612x412` → `[612, 412]`; anything else is zero, which fails the check that reads it. */
function sizeOf(text: string | undefined): [number, number] {
	const match = (text ?? "").match(/^(\d+)x(\d+)/);
	return match ? [Number(match[1]), Number(match[2])] : [0, 0];
}

/** A point delta, allowing a pixel of rounding from the snapshot's scale factor. */
function near(actual: number, expected: number): boolean {
	return Math.abs(actual - expected) <= 2;
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(`e2e-browser: SKIP  the surface is macOS-only; running ${process.platform}`);
		return 1;
	}
	const server = Bun.serve({
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			const body = path === "/popup" ? POPUP_PAGE : path === "/" ? REMOTE_PAGE : undefined;
			return body === undefined
				? new Response("not found", { status: 404 })
				: new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});
	const origin = `http://127.0.0.1:${server.port}`;
	const scratch = await mkdtemp(join(tmpdir(), "crust-e2e-browser-"));
	const frontmost = guardFocus();
	const verdict = new Verdict();
	try {
		await mkdir(join(scratch, "public"), { recursive: true });
		// The example imports `crust`, which resolves through the checkout's exports map; a scratch
		// copy has no install, so one symlink stands in, `scripts/window/sandbox.ts` does the same.
		await mkdir(join(scratch, "node_modules"), { recursive: true });
		await symlink(REPO, join(scratch, "node_modules", "crust"), "dir");
		await writeFile(join(scratch, "crust.config.ts"), configSource(origin), "utf8");
		await writeFile(join(scratch, "main.ts"), MAIN_SOURCE, "utf8");
		await writeFile(join(scratch, "public", "index.html"), pageSource(origin), "utf8");

		const run = await probe({
			command: [
				process.execPath,
				RUNTIME,
				"--config",
				"crust.config.ts",
				"--entry",
				"main.ts",
			],
			cwd: scratch,
			match: /page\s+done/,
			timeoutMs: APP_TIMEOUT_MS,
		});
		if (run.matched === null) console.log(`${run.stdout}\n${run.stderr}`);
		const stdout = run.stdout;

		verdict.check(
			"two tabs open",
			(value(stdout, "open1") ?? "").includes('"ok":true') &&
				(value(stdout, "open2") ?? "").includes('"ok":true'),
			`browser.open → ${value(stdout, "open1") ?? "no answer"} / ${value(stdout, "open2") ?? "no answer"}`,
		);
		verdict.check(
			"state title",
			value(stdout, "state") === "Remote Title",
			`title = ${value(stdout, "state") ?? "none"}`,
		);
		const [w1, h1] = sizeOf(value(stdout, "shot first"));
		const [w2, h2] = sizeOf(value(stdout, "shot second"));
		verdict.check(
			"insets re-applied",
			w1 > 0 && near(w1, w2) && near(h1 - h2, TALLER),
			`surface ${w1}x${h1} → ${w2}x${h2}; top inset +${TALLER} must be the height lost`,
		);
		verdict.check(
			"hide then show",
			(value(stdout, "hide") ?? "").includes('"ok":true') &&
				(value(stdout, "show") ?? "").includes('"ok":true'),
			`browser.update → ${value(stdout, "hide") ?? "no answer"} / ${value(stdout, "show") ?? "no answer"}`,
		);
		verdict.check(
			"closed label is gone",
			(value(stdout, "closed2") ?? "").includes('"closed":true') &&
				(value(stdout, "gone2") ?? "").includes('"code":"not-found"'),
			`close tab-2 → ${value(stdout, "closed2") ?? "no answer"}; state → ${value(stdout, "gone2") ?? "no answer"}`,
		);
		const [w3, h3] = sizeOf(value(stdout, "shot third"));
		const [pw1, ph1] = sizeOf(value(stdout, "capture first"));
		const [pw2, ph2] = sizeOf(value(stdout, "capture second"));
		verdict.check(
			"window resized",
			near(pw1 - pw2, NARROWER) && ph1 > ph2 && ph2 > 0,
			`app page ${pw1}x${ph1} → ${pw2}x${ph2}; asked for ${NARROWER} narrower`,
		);
		// The surface must lose exactly what the page lost: its insets are resolved natively, so a
		// resize needs no page call and the margins stay put.
		verdict.check(
			"resize moves the surface",
			pw1 > pw2 && near(w1 - w3, pw1 - pw2) && near(h2 - h3, ph1 - ph2),
			`surface ${w1}x${h1}, ${w2}x${h2}, then ${w3}x${h3}; page lost ${pw1 - pw2}x${ph1 - ph2}`,
		);
		verdict.check(
			"one window",
			(value(stdout, "windows") ?? "0") === "1",
			"window.list length",
		);
		const refused = value(stdout, "refused") ?? "";
		verdict.check(
			"origin refused",
			refused.includes('"code":"bad-request"') && refused.includes("not-allowed.test"),
			`foreign origin → ${refused || "no answer"}`,
		);
		verdict.check(
			"capture denied",
			(value(stdout, "capture-denied") ?? "").includes("NotAllowedError"),
			`getUserMedia → ${value(stdout, "capture-denied") ?? "no answer"}`,
		);
		const popups = JSON.parse(value(stdout, "popups") ?? "[]") as Array<{
			url?: string;
			handedToOpener?: boolean;
			reason?: string;
		}>;
		const allowedPopup = popups.find((event) => event.handedToOpener === true);
		const refusedPopup = popups.find((event) => event.handedToOpener === false);
		verdict.check(
			"popup to opener",
			allowedPopup?.url?.includes("/popup") === true,
			`allowed popup → ${JSON.stringify(allowedPopup) ?? "no event"}`,
		);
		verdict.check(
			"refused popup reported",
			refusedPopup?.url?.includes("not-allowed.test") === true &&
				typeof refusedPopup.reason === "string" &&
				refusedPopup.reason.length > 0,
			`refused popup → ${JSON.stringify(refusedPopup) ?? "no event"}`,
		);
		verdict.check(
			"close",
			(value(stdout, "close") ?? "").includes('"closed":true'),
			`browser.close → ${value(stdout, "close") ?? "no answer"}`,
		);
		verdict.check("done", run.matched !== null, run.matched ?? `no proving line; ${run.ended}`);
	} finally {
		await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
		server.stop(true);
		await restoreFocus(frontmost, { activated: true });
	}
	return verdict.report("e2e-browser");
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-browser: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
