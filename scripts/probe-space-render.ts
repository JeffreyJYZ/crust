#!/usr/bin/env bun
/**
 * Does a WKWebView inside a window on a hidden Space paint, and can it be captured?
 *
 *     bun run scripts/probe-space-render.ts
 *
 * One launch, one JSON line per case, the same shape `probe-capture-window-state.ts` prints.
 *
 * A target Space is chosen from EVERY managed display, and only one no display is showing. The
 * earlier version of this probe read a single machine-wide Space id, so on a two-display machine it
 * moved its window to the other display's current Space and measured it while the owner watched.
 * Two hard guards run before any capture: the chosen Space must be shown by no display, and
 * `CGWindowListCopyWindowInfo` under optionOnScreenOnly must not list the probe window. Either one
 * refuses by name and the run measures nothing.
 *
 * `SLSManagedDisplaySetCurrentSpace` is never sent. Nothing is launched through LaunchServices,
 * nothing activates and the cursor never moves.
 */
import { perfNative } from "@/cli/perf/perf-native.ts";
import { slsNative } from "@/cli/perf/sls-native.ts";
import { shim } from "@/platform/darwin/index.ts";
import { cls, cstr, S } from "@/platform/darwin/objc.ts";
import { DarwinPlatform } from "@/platform/darwin/platform.ts";
import { capture } from "./capture-fullscreen/shot.ts";
import { PAGE, REPAINT } from "./probe-space-pages.ts";
import { facts, settle } from "./probe-space-settle.ts";
import { chooseTarget, readDisplays } from "@/platform/darwin/space-displays.ts";
import { guardHidden, guardOnScreen } from "@/platform/darwin/space-guard.ts";

/** Report a refusal and measure nothing; the caller exits non-zero so a run cannot look green. */
function refuse(reason: string, extra: Record<string, unknown> = {}): never {
	console.log(JSON.stringify({ refused: reason, ...extra }));
	process.exit(3);
}

async function main(): Promise<void> {
	if (process.platform !== "darwin") refuse(`no WKWebView on ${process.platform}`);
	const sls = slsNative();
	if (Number(sls.sls_available() ?? 0) !== 1)
		refuse("SkyLight did not resolve its Space functions");

	// Selection, decided before a window exists so an unusable machine costs nothing.
	const displays = readDisplays(sls);
	const chosen = chooseTarget(sls);
	if ("refused" in chosen) refuse(chosen.refused, { displays });
	const hidden = guardHidden(Number(sls.sls_space_in_use(BigInt(chosen.target)) ?? -1), chosen.target);
	if (!hidden.ok) refuse(hidden.refused ?? "the target Space is shown by a display", { chosen });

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
	// Always off-display, in the frame world, so no placement argument can put it on a desktop.
	const win = Number(shim().symbols.shim_window_new(-4000, -4000, 480, 320, 0n, 2n, 0) ?? 0);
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
			if (path === "/repaint")
				return new Response(REPAINT, { headers: { "content-type": "text/html" } });
			return new Response(PAGE, { headers: { "content-type": "text/html" } });
		},
	});
	shim().symbols.shim_webview_load(web, cstr(`http://127.0.0.1:${server.port}/`));
	platform.pump(16);

	const home = Number(sls.sls_window_space(win) ?? 0n);
	const rows: Record<string, unknown>[] = [];
	const state = (label: string) => ({
		case: label,
		space: Number(sls.sls_window_space(win) ?? 0n),
		// Every display's own current Space, so a row can be checked against what the owner sees.
		displayCurrent: readDisplays(sls).map((display) => display.current),
		onScreenListed: Number(sls.sls_cg_listed_on_screen(win) ?? -1),
		occlusionState: Number(native.perf_occlusion_state(win) ?? -1n),
		pageReady: ready,
	});

	try {
		// The control is a window on a display's current Space by design, so the on-screen
		// guard does not apply to it. It exists to prove what the moved rows are compared against.
		await settle(win, () => ready);
		const control = await capture(web);
		rows.push({ ...state("current"), ...facts(control) });

		const sent = Number(sls.sls_move_window(win, BigInt(chosen.target)) ?? 0) === 1;
		// The hard guard, and only here: after the move, a window any display is showing is
		// never measured. A fresh window always starts on a current Space, which is why this
		// cannot run before the move.
		const visible = guardOnScreen(Number(sls.sls_cg_listed_on_screen(win) ?? -1));
		if (!visible.ok) refuse(visible.refused ?? "the probe window is on screen", { home });
		await settle(win, () => true);
		const moved = await capture(web);
		const movedOcclusion = await capture(web, { ignoreOcclusion: true });
		const movedPrime = await capture(web, { prime: true });
		shim().symbols.shim_webview_load(web, cstr(`http://127.0.0.1:${server.port}/repaint`));
		await settle(win, () => repainted);
		const fresh = await capture(web);
		rows.push({
			...state("moved"),
			moved: sent,
			target: chosen.target,
			targetWindows: chosen.windows,
			targetFallback: chosen.fallback,
			...facts(moved),
			occlusion: facts(movedOcclusion),
			prime: facts(movedPrime),
			fresh,
		});
	} finally {
		if (home > 0) sls.sls_move_window(win, BigInt(home));
		const restored = Number(sls.sls_window_space(win) ?? 0n);
		S.v0(win, "close");
		platform.stopPump();
		server.stop(true);
		for (const row of rows) console.log(JSON.stringify(row));
		console.log(
			JSON.stringify({
				case: "screen",
				displayCurrentBefore: displays.map((display) => display.current),
				displayCurrentAfter: readDisplays(sls).map((display) => display.current),
				home,
				restored,
				restoredHome: restored === home,
				target: chosen.target,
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
