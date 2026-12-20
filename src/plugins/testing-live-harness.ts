/**
 * The live proof's harness: a real `WKWebView` in a borderless window ordered front off every display
 * (-4000, -4000), which is the arrangement `network-probe.ts` measured as "visible to WebKit, appears
 * nowhere". Nothing is activated and no cursor moves. Every private-SPI hold is released by `stop()`, so
 * the test's `finally` has exactly one thing to undo.
 *
 * Split from `testing-live.test.ts` so the assertions read as assertions; the occlusion and composited
 * holds each have their own home beside this one.
 */

import { cstr, S } from "../platform/darwin/objc.ts";
import { PAGE_BRIDGE_SOURCE } from "../platform/darwin/content-world-source.ts";
import { LIVE_PAGE } from "./testing-live-page.ts";
import {
	disableOcclusion,
	keepAwake,
	occlusionHolds,
	reassertOcclusion,
	releaseOcclusion,
} from "./testing-live-occlusion.ts";
import { compositedAvailable, holdComposited } from "./testing-live-prime.ts";

export interface LivePage {
	/**
	 * What the boot actually achieved: the handles it made and every private-SPI hold it took. The
	 * test asserts these, because a boot that silently skipped a hold would still answer a webview
	 * handle and every later command would then fail for the wrong reason.
	 */
	facts: LiveFacts;
	/** The webview handle a testing adapter resolves to. */
	web: number;
	/** Frames the page has drawn, as it reports them. */
	frames: () => number;
	/** The page's last visibility and heartbeat, as it reports them. */
	signals: () => {
		visibility: () => string;
		heartbeat: () => number;
	};
	/** The bridge-less adapter, for the plain-assignment control and a trivial evaluate. */
	evaluate: (script: string) => Promise<unknown>;
	/** The page's own loopback server, pinned to development mode for its diagnostics. */
	server: ReturnType<typeof Bun.serve>;
	/** Release every SPI hold, close the window, stop the pump and the server. */
	stop: () => void;
}

export interface LiveFacts {
	web: number;
	scriptInstalled: number;
	window: number;
	composited: boolean;
	keptAwake: number;
	occlusionDisabled: boolean;
	occlusionHolds: number;
	occlusionReasserted: number;
	loaded: number;
}

/**
 * Boot the page and hold what an off-screen webview needs to draw. Throws by name if this macOS lacks
 * the private selector, which is a hard failure in the test rather than a silent skip.
 */
export async function startLivePage(): Promise<LivePage> {
	const { DarwinPlatform } = await import("../platform/darwin/platform.ts");
	const { shim } = await import("../platform/darwin/index.ts");
	const { darwinTestingAdapter } = await import("./testing-darwin.ts");

	let frames = 0;
	let heartbeat = 0;
	let visibility = "n/a";
	// Bun 1.5 defaults a serve to production when NODE_ENV is unset (`server.development` reads
	// false); this harness always ran development mode, and the console tap and evaluate callbacks
	// the live proof reads are its diagnostics, so the mode is pinned instead of left to the default.
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		development: true,
		fetch: (req) => {
			const u = new URL(req.url);
			if (u.pathname === "/frames") {
				frames = Number(u.searchParams.get("n") ?? 0);
				return new Response("ok");
			}
			if (u.pathname === "/heartbeat") {
				heartbeat = Number(u.searchParams.get("n") ?? 0);
				visibility = u.searchParams.get("v") ?? "n/a";
				return new Response("ok");
			}
			return new Response(LIVE_PAGE, {
				headers: { "content-type": "text/html; charset=utf-8" },
			});
		},
	});
	const platform = new DarwinPlatform({
		appName: "crust-testing",
		activate: "never",
	});
	let win = 0;
	let web = 0;
	let releasePrime: (() => void) | undefined;
	const facts: LiveFacts = {
		web: 0,
		scriptInstalled: 0,
		window: 0,
		composited: false,
		keptAwake: 0,
		occlusionDisabled: false,
		occlusionHolds: 0,
		occlusionReasserted: 0,
		loaded: 0,
	};
	try {
		await platform.start();
		platform.pump(16);
		// A configuration of this test's own: `webviewConfiguration()` is the app-wide one, and
		// installing on it would leave every later test in this process believing its bridge is
		// already there (measured: content-world's "refuses a URL with no token" then saw 2 scripts).
		const configuration = Number(shim().symbols.shim_webview_configuration() ?? 0);
		web = Number(shim().symbols.shim_webview_new(configuration, 480, 320) ?? 0);
		facts.web = web;
		// The same page-world script the bridge installs: the console tap plus `crustInvoke`.
		const page = Number(shim().symbols.shim_content_world_named(0) ?? 0);
		facts.scriptInstalled = Number(
			shim().symbols.shim_webview_add_user_script(web, page, cstr(PAGE_BRIDGE_SOURCE), 1) ??
				0,
		);
		const url = `http://127.0.0.1:${server.port}/`;
		win = Number(shim().symbols.shim_window_new(-4000, -4000, 480, 320, 0n, 2n, 0) ?? 0);
		facts.window = win;
		S.v1(win, "setContentView:", web);
		// A never-composited view never calls back; hold the bit for this test's lifetime.
		facts.composited = compositedAvailable(web);
		if (facts.composited) releasePrime = holdComposited(web).release;
		// Trap: WebKit suspends rendering for a window it considers occluded, and a suspended
		// webview never services the evaluate callback, "the page did not answer". This window
		// is off every display, so the page boots `visibilityState=hidden` with zero frames
		// unless this private selector is applied. Before orderFrontRegardless: WebKit caches
		// occlusion at first visibility. Dev-only scaffold, never a shipped default;
		// scripts/perf/in-process.ts applies the same remedy for the same reason.
		// macOS may nap the WebContent process while our own pump keeps ticking; hold the same
		// NSProcessInfo activity the perf recorder uses, for the whole test.
		facts.keptAwake = keepAwake();
		// The owner records this override, so a capture that opts in shares the count instead of
		// re-enabling detection under this running page.
		facts.occlusionDisabled = disableOcclusion(web);
		facts.occlusionHolds = occlusionHolds(web);
		// Public counterpart from scripts/perf/in-process.ts: join the active Space without
		// activating the app, or WebKit still keeps the display link idle.
		S.vq1(win, "setCollectionBehavior:", 1);
		S.v0(win, "orderFrontRegardless");
		// Re-assert at first visibility; WebKit caches occlusion there (perf/launch.ts does this).
		reassertOcclusion(web);
		facts.occlusionReasserted = occlusionHolds(web);
		facts.loaded = Number(shim().symbols.shim_webview_load(web, cstr(url)) ?? 0);
	} catch (error) {
		releaseOcclusion(web);
		releasePrime?.();
		if (win) S.v0(win, "close");
		platform.stopPump();
		server.stop(true);
		throw error;
	}

	return {
		facts,
		web,
		frames: () => frames,
		signals: () => ({
			visibility: () => visibility,
			heartbeat: () => heartbeat,
		}),
		evaluate: (script) => darwinTestingAdapter(() => web).evaluate(undefined, script),
		server,
		stop: () => {
			releaseOcclusion(web);
			releasePrime?.();
			if (win) S.v0(win, "close");
			platform.stopPump();
			server.stop(true);
		},
	};
}
