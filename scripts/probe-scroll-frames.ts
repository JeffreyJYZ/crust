#!/usr/bin/env bun
/**
 * Measures what a real scroll costs in a crust window, without OS input and without taking focus:
 * the page drives its own scroll once per animation frame and records the frame intervals, so the
 * number is the compositor's cadence rather than the reporter's opinion.
 *
 *     bun run scripts/probe-scroll-frames.ts [htmlFile] [ms]
 *
 * The window is offscreen at negative coordinates and is never ordered front, because a visible probe
 * window at 60,60 takes the owner's focus under his work even with mouse events ignored. The occlusion
 * hold in `scroll-frames-surface.ts` is what makes `evaluate` complete on a window nobody can see.
 *
 * An occluded WKWebView does not service `-evaluateJavaScript:`, so every evaluation is bounded and a
 * missing completion is a named refusal in seconds, never a hang. The draft run measured the failure
 * this prevents: it sat at its 900 s cap with no survivor process.
 *
 * It prints one JSON line per run. `verdict` is `measured` with the summary, `refused` with the fact
 * that was missing; a refusal exits 3 so a run cannot look green.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cls, S } from "@/platform/darwin/objc.ts";
import { shim } from "@/platform/darwin/index.ts";
import { perfNative } from "@/cli/perf/perf-native.ts";
import { DarwinPlatform } from "@/platform/darwin/platform.ts";
import { darwinTestingAdapter } from "@/plugins/testing-darwin.ts";
import { survivorsOf } from "./harness/process.ts";
import { judge, readMeasurement } from "./scroll-frames.ts";
import { instrumented } from "./scroll-frames-page.ts";
import { createProbeSurface, loadInto } from "./scroll-frames-surface.ts";

const MEASURE_MS = Number(process.argv[3] ?? 3000);
const LOAD_CAP_MS = 15_000;
const EVAL_CAP_MS = 5_000;
const RESULT_CAP_MS = 15_000;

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

async function main(): Promise<void> {
	if (process.platform !== "darwin") refuse(`no WKWebView on ${process.platform}`);
	if (!Number.isFinite(MEASURE_MS) || MEASURE_MS <= 0)
		refuse(`measure window ${MEASURE_MS} is not positive`);
	const file = resolve(
		process.argv[2] ?? `${process.env.HOME}/Downloads/hanoi-crust/hanoi-visual.html`,
	);

	const served = instrumented(readFileSync(file, "utf8"));
	let ready = false;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request) => {
			if (new URL(request.url).pathname === "/ready") {
				ready = true;
				return new Response("ok");
			}
			return new Response(served, { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});

	const platform = new DarwinPlatform({ appName: "crust-scroll-probe", activate: "never" });
	let surface: ReturnType<typeof createProbeSurface> | undefined;
	const rows: Record<string, unknown>[] = [];
	try {
		await platform.start();
		platform.pump(16);
		// Accessory: no Dock tile and no menu-bar takeover, so a probe is not visible there.
		S.vq1(S.p0(cls("NSApplication"), "sharedApplication", true), "setActivationPolicy:", 1);
		surface = createProbeSurface(900, 640);

		if (loadInto(surface.web, `http://127.0.0.1:${server.port}/`) !== 1)
			refuse("the webview refused to load the page");
		const loadedAt = performance.now();
		while (!ready && performance.now() - loadedAt < LOAD_CAP_MS) await Bun.sleep(20);
		if (!ready) refuse(`the page did not signal ready within ${LOAD_CAP_MS} ms`);

		const { web } = surface;
		const adapter = darwinTestingAdapter(() => web);
		const evaluate = (script: string, what: string): Promise<string> =>
			bounded(
				adapter.evaluate(undefined, script).then((answer) => String(answer)),
				EVAL_CAP_MS,
				what,
			);

		const hook = await evaluate("String(typeof window.__scroll)", "typeof window.__scroll");
		if (hook !== "function") refuse(`the page has no scroll hook: got ${JSON.stringify(hook)}`);

		const started = performance.now();
		await evaluate(`window.__scroll(${MEASURE_MS}); "started"`, "the scroll hook was not called");
		let raw = "";
		while (performance.now() - started < MEASURE_MS + RESULT_CAP_MS) {
			raw = await evaluate("String(window.__scrollResult || '')", "the scroll result was never read");
			if (raw !== "") break;
			await Bun.sleep(100);
		}
		const measurement = readMeasurement(raw);
		if (measurement === undefined) refuse(`the page posted no measurement: ${raw.slice(0, 120)}`);

		const verdict = judge({ ...measurement, ms: MEASURE_MS });
		rows.push({
			verdict: verdict.ok ? "measured" : "refused",
			...(verdict.ok ? verdict.summary : { refused: verdict.refused }),
			ms: MEASURE_MS,
			occHeld: surface.occlusionHeld,
			primed: surface.primed,
			// The window facts read from AppKit, not only the ones the page just reported.
			occlusionState: Number(perfNative().perf_occlusion_state(surface.win) ?? -1n),
			onActiveSpace: S.b0(surface.win, "isOnActiveSpace"),
			scrollTop: measurement.last,
			range: measurement.range,
			movedFrames: measurement.movedFrames,
		});
		if (!verdict.ok) refuse(verdict.refused);
	} finally {
		// The surface takes the window down and clears the composited bit, on a refusal and on a
		// timeout as well as on success.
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
