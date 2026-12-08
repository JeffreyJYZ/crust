#!/usr/bin/env bun
/**
 * Measures what a real scroll costs in a crust window, without OS input and without taking focus:
 * the page drives its own scroll once per animation frame and records the frame intervals, so the
 * number is the compositor's cadence rather than the reporter's opinion.
 *
 *     bun run scripts/probe-scroll-frames.ts [htmlFile] [ms]
 *     bun run scripts/probe-scroll-frames.ts [htmlFile] --hitch [ms] [--force-gc]
 *
 * The default reports the frame summary. `--hitch` runs the same page for a long window (60 s unless
 * told otherwise), lists every frame interval over 25 ms with the elapsed time it began at, and tests
 * that list for a fixed period, because a stable period means a scheduled task rather than load.
 *
 * The window is offscreen at negative coordinates and is never ordered front, because a visible probe
 * window at 60,60 takes the owner's focus under his work even with mouse events ignored. The occlusion
 * hold in `scroll-frames-surface.ts` is what makes `evaluate` complete on a window nobody can see.
 *
 * Every evaluation is bounded, so a missing completion is a named refusal in seconds, never a hang.
 * It prints one JSON line per run; a refusal exits 3 so a run cannot look green.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cls, S } from "@/platform/darwin/objc.ts";
import { shim } from "@/platform/darwin/index.ts";
import { DarwinPlatform } from "@/platform/darwin/platform.ts";
import { darwinTestingAdapter } from "@/plugins/testing-darwin.ts";
import { survivorsOf } from "./harness/process.ts";
import { armDrain } from "./scroll-frames-drain.ts";
import type { DoneFlag } from "./scroll-frames-hitches.ts";
import { measureHitches, measureShort } from "./scroll-frames-measure.ts";
import { instrumented } from "./scroll-frames-page.ts";
import { createProbeSurface, loadInto } from "./scroll-frames-surface.ts";

const EVAL_CAP_MS = 5000;
const LOAD_CAP_MS = 15_000;
const SHORT_MS = 3000;
const HITCH_MS = 60_000;

/** A refusal is a finding, not a crash: it exits 3 with the fact that was missing. */
class Refusal extends Error {}

/** Rows the `finally` already printed, so the catch does not report the same failure twice. */
let printed = 0;

function refuse(line: string): never {
	throw new Refusal(line);
}

/** Bound one promise, so a missing WebKit completion answers instead of hanging the probe. */
async function bounded<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const cap = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new Refusal(`the page never answered: ${what} after ${ms} ms`)),
			ms,
		);
	});
	try {
		return await Promise.race([work, cap]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

/** The command line: a file, an optional duration, and the hitch mode with its arm flags. */
function parseArgs(argv: readonly string[]): {
	file: string;
	hitch: boolean;
	ms: number;
	forceGc: boolean;
	drain: boolean;
	noScroll: boolean;
} {
	const rest = argv.filter((arg) => !arg.startsWith("--"));
	const hitch = argv.includes("--hitch");
	const file = resolve(rest[0] ?? `${process.env.HOME}/Downloads/hanoi-crust/hanoi-visual.html`);
	const ms = Number(rest[1] ?? (hitch ? HITCH_MS : SHORT_MS));
	return {
		file,
		hitch,
		ms,
		// The app loop's 16 ms deep-link drain, off by default so a plain run is the baseline.
		drain: argv.includes("--drain"),
		forceGc: argv.includes("--force-gc"),
		// Leave the page's scrollTo out but keep its rAF loop: scroll work against WebKit's own.
		noScroll: argv.includes("--no-scroll"),
	};
}

async function main(): Promise<void> {
	if (process.platform !== "darwin") refuse(`no WKWebView on ${process.platform}`);
	const options = parseArgs(process.argv.slice(2));
	if (!Number.isFinite(options.ms) || options.ms <= 0)
		refuse(`measure window ${options.ms} is not positive`);

	const served = instrumented(readFileSync(options.file, "utf8"));
	let ready = false;
	let finished = false;
	const done: DoneFlag = { done: false };
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request) => {
			const path = new URL(request.url).pathname;
			if (path === "/ready") {
				ready = true;
				return new Response("ok");
			}
			if (path === "/done") {
				finished = true;
				done.done = true;
				return new Response("ok");
			}
			return new Response(served, { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});

	const platform = new DarwinPlatform({ appName: "crust-scroll-probe", activate: "never" });
	let surface: ReturnType<typeof createProbeSurface> | undefined;
	let drain: ReturnType<typeof armDrain> | undefined;
	const rows: Record<string, unknown>[] = [];
	try {
		await platform.start();
		platform.pump(16);
		// Accessory: no Dock tile and no menu-bar takeover, so a probe is not visible there.
		S.vq1(S.p0(cls("NSApplication"), "sharedApplication", true), "setActivationPolicy:", 1);
		surface = createProbeSurface(900, 640);
		const probe = surface;
		if (loadInto(probe.web, `http://127.0.0.1:${server.port}/`) !== 1)
			refuse("the webview refused to load the page");
		const loadedAt = performance.now();
		while (!ready && performance.now() - loadedAt < LOAD_CAP_MS) await Bun.sleep(20);
		if (!ready) refuse(`the page did not signal ready within ${LOAD_CAP_MS} ms`);

		const adapter = darwinTestingAdapter(() => probe.web);
		const evaluate = (script: string, what: string): Promise<string> =>
			bounded(
				adapter.evaluate(undefined, script).then((answer) => String(answer)),
				EVAL_CAP_MS,
				what,
			);

		const hook = await evaluate("String(typeof window.__scroll)", "typeof window.__scroll");
		if (hook !== "function") refuse(`the page has no scroll hook: got ${JSON.stringify(hook)}`);

		// The app loop's own 16 ms drain is armed or not for this run, so "does that timer cost the
		// page frames" is an arm rather than a theory.
		if (options.hitch && options.drain) drain = armDrain(true);

		if (options.hitch) rows.push(...(await measureHitches(evaluate, { ...options, done })));
		else rows.push(await measureShort(evaluate, options.ms, surface, done));
		if (!finished) refuse("the page never signalled that it finished");
		if (rows.some((row) => row.verdict === "refused")) process.exitCode = 3;
	} finally {
		// The surface takes the window down and clears the composited bit, on a refusal and on a
		// timeout as well as on success.
		drain?.stop();
		surface?.teardown();
		const leftVisible =
			surface === undefined
				? 0
				: Number(shim().symbols.shim_window_is_visible(surface.win) ?? -1);
		platform.stopPump();
		server.stop(true);
		const survivors = await survivorsOf(import.meta.path);
		for (const row of rows) console.log(JSON.stringify(row));
		printed += rows.length;
		console.log(
			JSON.stringify({
				verdict: "cleanup",
				windowGone: leftVisible === 0,
				leftVisible,
				survivors: survivors.length,
				drainTicks: drain?.ticks() ?? 0,
			}),
		);
		if (leftVisible !== 0 || survivors.length > 0) {
			console.log(JSON.stringify({ verdict: "refused", refused: "the probe left state behind" }));
			process.exitCode = 3;
		}
	}
}

main()
	.catch((thrown: unknown) => {
		// The `finally` printed a refusal row with its evidence already; a second copy would read as a
		// second failure. Only a throw before any row existed needs a line of its own.
		if (printed === 0) {
			const reason = thrown instanceof Error ? thrown.message : String(thrown);
			console.log(JSON.stringify({ verdict: "refused", refused: reason }));
		}
		process.exitCode = thrown instanceof Refusal ? 3 : 1;
	})
	.finally(() => {
		// Nothing else can run now that the server and pump are down; exit explicitly so a WebKit
		// helper cannot hold the process open past its own report.
		process.exit(process.exitCode ?? 0);
	});
