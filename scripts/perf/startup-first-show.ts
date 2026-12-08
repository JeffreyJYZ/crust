/**
 * The first show on the real platform, one process: the launch finish deferred exactly as the
 * runtime defers it, a served page, a real window, and the menu read before and after the window
 * is ordered. Then the window server's own composited pixels, so "ordered before the bar" cannot
 * hide behind a page that never actually painted.
 *
 * The window is moved off every display immediately after it is ordered, the page is kept awake
 * and held composited like the other live probes, and the app is never activated.
 *
 *   probe-run -c 'timeout 40 bun scripts/perf/startup-first-show.ts'
 */
import { loadavg, tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ptr } from "bun:ffi";
import { firstShowNative } from "./startup-first-show-native.ts";
import { FIRST_SHOW_PAGE, summarizeRaw } from "./startup-first-show-pixels.ts";

function fail(why: string): never {
	console.log(`startup-first-show: FAIL ${why}`);
	process.exit(1);
}

async function main(): Promise<void> {
	if (process.platform !== "darwin") fail("needs macOS/WebKit");
	process.env.CRUST_TEST = "1";
	const { DarwinPlatform } = await import("../../src/platform/darwin/platform.ts");
	const { shim } = await import("../../src/platform/darwin/index.ts");
	const { liveMainMenu } = await import("../../src/platform/darwin/menu-default.ts");
	const { S } = await import("../../src/platform/darwin/objc.ts");
	const { windowStateAdapter } =
		await import("../../src/platform/darwin/window-state-adapter.ts");
	const { disableOcclusion, keepAwake, reassertOcclusion, releaseOcclusion } =
		await import("../../src/plugins/testing-live-occlusion.ts");
	const { compositedAvailable, holdComposited } =
		await import("../../src/plugins/testing-live-prime.ts");

	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () =>
			new Response(FIRST_SHOW_PAGE, {
				headers: { "content-type": "text/html; charset=utf-8" },
			}),
	});
	const native = firstShowNative();
	const platform = new DarwinPlatform({
		appName: "crust-first-show",
		activate: "never",
		finishAtFirstWindow: true,
	});
	const dir = mkdtempSync(join(tmpdir(), "crust-first-show-"));
	let web = 0;
	let prime: { release(): void } | undefined;
	let held = false;
	try {
		await platform.start();
		platform.pump(16);
		const menuAtStart = Number(shim().symbols.shim_menu_ready() ?? 0);
		const barAtStart = liveMainMenu();
		platform.createWindow({
			label: "main",
			url: `http://127.0.0.1:${server.port}/`,
			width: 240,
			height: 160,
			title: "first show",
			activate: false,
		});
		const menuAfterShow = Number(shim().symbols.shim_menu_ready() ?? 0);
		const bar = liveMainMenu();
		const items = bar === 0 ? -1 : S.q0(bar, "numberOfItems");
		const win = platform.nativeWindow("main") ?? 0;
		web = platform.webview("main") ?? 0;
		if (!win || !web) fail("the window has no native pointers");
		// Off every display at once: the probe measures pixels, and the human's screen is theirs.
		windowStateAdapter((label) => platform.nativeWindow(label) ?? 0).setPosition?.("main", {
			x: -4000,
			y: -4000,
		});
		keepAwake();
		held = disableOcclusion(web);
		reassertOcclusion(web);
		if (compositedAvailable(web)) prime = holdComposited(web);
		const deadline = Date.now() + 10_000;
		let painted = false;
		while (Date.now() < deadline) {
			await new Promise((done) => setTimeout(done, 25));
			if (native.first_show_title_done(web) === 1) {
				painted = true;
				break;
			}
		}
		const raw = join(dir, "pixels.raw");
		const path = new TextEncoder().encode(`${raw}\0`);
		const captured = native.first_show_capture(win, ptr(path)) === 1;
		const pixels = captured ? summarizeRaw(raw) : undefined;
		const record = {
			menuAtStart,
			barAtStart: barAtStart === 0 ? "none" : barAtStart,
			menuAfterShow,
			menuItems: items,
			visible: Number(shim().symbols.shim_window_is_visible(win) ?? -1),
			occlusionState: S.q0(win, "occlusionState"),
			occlusionDisabled: held,
			painted,
			captured,
			pixels,
			load: Math.round((loadavg()[0] ?? 0) * 100) / 100,
		};
		console.log(JSON.stringify(record));
		if (menuAtStart !== 0 || barAtStart !== 0) fail("the bar existed before the first show");
		if (menuAfterShow !== 1 || items < 1) fail("the window showed without its menus");
		if (!painted) fail("the page never painted");
		if (!pixels?.expected.page || !pixels?.expected.block)
			fail("the capture does not hold the page's own colours");
	} finally {
		prime?.release();
		if (held && web) releaseOcclusion(web);
		try {
			platform.destroy("main");
			platform.stopPump();
		} catch {
			// An exit trap cannot report; the window may already be gone.
		}
		await server.stop(true);
		rmSync(dir, { recursive: true, force: true });
	}
}

await main();
process.exit(0);
