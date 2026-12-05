#!/usr/bin/env bun
/**
 * Does a WKWebView inside a window on a NON-CURRENT Space paint, and can it be captured?
 *
 *     bun run scripts/probe-space-render.ts
 *
 * One launch, one JSON line per case, the same shape `probe-capture-window-state.ts` prints: the
 * window facts, the seam's answer and the decoded picture.
 *
 *   current  the control: the window on the Space the process started on.
 *   moved    the same window sent to a Space the human is not looking at, via private SkyLight
 *            `SLSMoveWindowsToManagedSpace`. The active Space is read before and after and printed
 *            as its own row, because "the screen did not move" is why this mode would be usable.
 *
 * `SLSManagedDisplaySetCurrentSpace` is never sent: it is the one call that takes the human's
 * screen. Nothing is launched through LaunchServices, nothing activates and the cursor never moves.
 */

import { perfNative } from "@/cli/perf/perf-native.ts";
import { slsNative } from "@/cli/perf/sls-native.ts";
import { shim } from "@/platform/darwin/index.ts";
import { cls, cstr, S } from "@/platform/darwin/objc.ts";
import { DarwinPlatform } from "@/platform/darwin/platform.ts";
import { capture } from "./capture-fullscreen/shot.ts";
import { onScreen, PAGE, REPAINT } from "./probe-space-pages.ts";
import { facts, settle } from "./probe-space-settle.ts";
async function main(): Promise<void> {
	if (process.platform !== "darwin") {
		console.log(JSON.stringify({ unreachable: `no WKWebView on ${process.platform}` }));
		process.exit(0);
	}
	const sls = slsNative();
	if (Number(sls.sls_available() ?? 0) !== 1) {
		console.log(JSON.stringify({ unreachable: "SkyLight did not resolve its Space functions" }));
		process.exit(0);
	}
	const startedActive = Number(sls.sls_active_space() ?? 0n);
	// The Space to move into: the first managed Space that is not the current one.
	let target = 0;
	const count = Number(sls.sls_space_count() ?? 0);
	for (let i = 0; i < count && target === 0; i += 1) {
		const id = Number(sls.sls_space_id(i) ?? -1n);
		if (id > 0 && id !== startedActive) target = id;
	}
	if (target === 0) {
		console.log(
			JSON.stringify({ unreachable: "no second Space exists; a move would be the current one" }),
		);
		process.exit(0);
	}

	const platform = new DarwinPlatform({ appName: "crust-space-probe", activate: "never" });
	const log = console.log;
	console.log = (...args: unknown[]) => process.stderr.write(`${args.join(" ")}\n`);
	try {
		await platform.start();
	} finally {
		console.log = log;
	}
	const app = S.p0(cls("NSApplication"), "sharedApplication", true);
	S.vq1(app, "setActivationPolicy:", 1); // accessory: this process never activates
	const native = perfNative();
	native.perf_keep_awake();

	const configuration = Number(shim().symbols.shim_webview_configuration() ?? 0);
	const web = Number(shim().symbols.shim_webview_new(configuration, 480, 320) ?? 0);
	const win = Number(
		shim().symbols.shim_window_new(
			onScreen() ? 80 : -4000,
			onScreen() ? 80 : -4000,
			480,
			320,
			0n,
			2n,
			0,
		) ?? 0,
	);
	S.v1(win, "setContentView:", web);
	S.v0(win, "orderFrontRegardless");
	let ready = false;
	let repainted = false;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request) => {
			const path = new URL(request.url).pathname;
			if (path === "/ready") {
				ready = true;
				return new Response("ok");
			}
			if (path === "/repainted") {
				repainted = true;
				return new Response("ok");
			}
			if (path === "/repaint") {
				return new Response(REPAINT, {
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});
	const loaded = Number(
		shim().symbols.shim_webview_load(web, cstr(`http://127.0.0.1:${server.port}/`)) ?? 0,
	);
	platform.pump(16);

	const home = Number(sls.sls_window_space(win) ?? 0n);
	const rows: Record<string, unknown>[] = [];
	const state = (label: string) => ({
		case: label,
		placement: onScreen() ? "onscreen" : "offscreen",
		space: Number(sls.sls_window_space(win) ?? 0n),
		active: Number(sls.sls_active_space() ?? 0n),
		onActiveSpace: Number(shim().symbols.shim_window_is_on_active_space(win) ?? -1),
		occlusionState: Number(native.perf_occlusion_state(win) ?? -1n),
		cgListed: Number(sls.sls_cg_listed(win) ?? -1),
		pageReady: ready,
		loaded,
	});

	try {
		// The control first, so a refusal here is not the move's doing.
		await settle(win, () => ready);
		const control = await capture(web);
		const controlOcclusion = await capture(web, { ignoreOcclusion: true });
		const controlPrime = await capture(web, { prime: true });
		rows.push({
			...state("current"),
			...facts(control),
			occlusion: facts(controlOcclusion),
			prime: facts(controlPrime),
		});

		// The measurement: the window leaves the current Space, the screen does not move.
		const sent = Number(sls.sls_move_window(win, BigInt(target)) ?? 0) === 1;
		await settle(win, () => true);
		const off = await capture(web);
		const offOcclusion = await capture(web, { ignoreOcclusion: true });
		const offPrime = await capture(web, { prime: true });
		// A page loaded after the move, so a retained bitmap cannot pass as a paint on this Space.
		shim().symbols.shim_webview_load(web, cstr(`http://127.0.0.1:${server.port}/repaint`));
		await settle(win, () => repainted);
		const fresh = await capture(web);
		rows.push({
			...state("moved"),
			moved: sent,
			target,
			...facts(off),
			occlusion: facts(offOcclusion),
			prime: facts(offPrime),
			repainted,
			fresh,
		});
	} finally {
		// Cleanup: back to the Space it started on, then closed.
		if (home > 0) sls.sls_move_window(win, BigInt(home));
		const restored = Number(sls.sls_window_space(win) ?? 0n);
		const endedActive = Number(sls.sls_active_space() ?? 0n);
		S.v0(win, "close");
		platform.stopPump();
		server.stop(true);
		for (const row of rows) console.log(JSON.stringify(row));
		console.log(
			JSON.stringify({
				case: "screen",
				startedActive,
				endedActive,
				moved: startedActive !== endedActive,
				home,
				restored,
				restoredHome: restored === home,
				target,
			}),
		);
	}
	process.exit(0);
}

main().catch((thrown: unknown) => {
	console.log(
		JSON.stringify({
			unreachable: `probe threw: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
		}),
	);
	process.exit(1);
});
