/**
 * Boot one offscreen WKWebView for frame measurement. The window is created at (-12000, -12000),
 * never ordered front and never activated; `orderBack:` at those coordinates is what starts the
 * frame clock without taking focus. The private occlusion selector is dev-only scaffolding, as in
 * `03-renderer.md`: without it WebKit suspends rAF on a non-frontmost window.
 */
import { perfNative } from "../../../src/cli/perf/perf-native.ts";
import { cstr, S } from "../../../src/platform/darwin/objc.ts";
import { DarwinPlatform } from "../../../src/platform/darwin/platform.ts";
import { shim } from "../../../src/platform/darwin/shim-instance.ts";
import { setTestingActivation } from "../../../src/plugins/activation-policy.ts";
import { darwinTestingAdapter } from "../../../src/plugins/testing-darwin.ts";
import { webkitNow } from "./proc.ts";

const sleep = (ms: number): Promise<void> =>
	new Promise((done) => setTimeout(done, ms));

export interface FrameBoot {
	platform: DarwinPlatform;
	server: ReturnType<typeof Bun.serve>;
	win: number;
	web: number;
	webPid: number;
	gpuPid: number | null;
	occlusion: boolean;
	occlusionState: number;
	keepAwake: boolean;
	info: string;
	evaluate(script: string): Promise<string>;
	cleanup(): void;
}

export async function bootFrame(publicDir: string): Promise<FrameBoot> {
	setTestingActivation("never");
	const native = perfNative();
	const webkitBefore = webkitNow();
	let platform: DarwinPlatform | undefined;
	let server: ReturnType<typeof Bun.serve> | undefined;
	let win = 0;
	let web = 0;
	const cleanup = (): void => {
		try {
			if (win) S.v0(win, "close");
		} catch {
			// Already closed.
		}
		try {
			platform?.stopPump();
		} catch {
			// Already stopped.
		}
		try {
			server?.stop(true);
		} catch {
			// Already stopped.
		}
	};
	try {
		server = Bun.serve({
			port: 0,
			fetch(request) {
				const path = new URL(request.url).pathname;
				const file = `${publicDir}${path === "/" ? "/frame.html" : path}`;
				if (!file.startsWith(publicDir))
					return new Response("not found", { status: 404 });
				return new Response(Bun.file(file));
			},
		});
		platform = new DarwinPlatform({
			appName: "crust-frame-attribution",
			activate: "never",
		});
		await platform.start();
		platform.pump(16);
		const config = Number(shim().symbols.shim_webview_configuration() ?? 0);
		web = Number(shim().symbols.shim_webview_new(config, 0, 0) ?? 0);
		win = Number(
			shim().symbols.shim_window_new(
				-12000,
				-12000,
				900,
				640,
				0n,
				2n,
				0,
			) ?? 0,
		);
		if (!web || !win) throw new Error("webview or window creation failed");
		const window = win;
		S.v1(window, "setContentView:", web);
		S.vb1(window, "setIgnoresMouseEvents:", 1);
		S.vq1(window, "setCollectionBehavior:", 1);
		const keepAwake = native.perf_keep_awake() === 1;
		const occlusion = native.perf_occlusion(web, 0) === 1;
		S.v1(window, "orderBack:", 0);
		if (!occlusion)
			throw new Error(
				"private occlusion selector absent: rAF would be suspended",
			);
		// Private AppKit state override, harness only: marks the window composited so WebKit does
		// not throttle rAF for a window ordered back off every display. Orders, shows and activates
		// nothing.
		S.vb1(window, "_setOcclusionStateIsVisible:", 1);
		const occlusionState = Number(native.perf_occlusion_state(window));
		const url = `http://127.0.0.1:${server.port}/frame.html`;
		if (!Number(shim().symbols.shim_webview_load(web, cstr(url)) ?? 0))
			throw new Error(`webview load failed for ${url}`);
		const adapter = darwinTestingAdapter(() => web);
		const evaluate = async (script: string): Promise<string> =>
			String(await adapter.evaluate(undefined, script));
		const readyBy = performance.now() + 8000;
		let info = "";
		while (performance.now() < readyBy) {
			try {
				const text = await evaluate(
					"window.__frames ? window.__frames.info() : ''",
				);
				if (text.includes('"ready":true')) {
					info = text;
					break;
				}
			} catch {
				// Page not mounted yet.
			}
			await sleep(150);
		}
		if (info === "") throw new Error("page never became ready");
		await sleep(300);
		const webPid = Number(S.q0(web, "_webProcessIdentifier"));
		// The GPU XPC service can start after the page is ready, so poll briefly. More than one
		// new GPU pid is ambiguous and reported as unavailable rather than guessed.
		let gpuPid: number | null = null;
		const gpuBy = performance.now() + 2500;
		while (performance.now() < gpuBy) {
			const fresh = webkitNow().gpu.filter(
				(pid) => !webkitBefore.gpu.includes(pid),
			);
			if (fresh.length === 1) {
				gpuPid = fresh[0] as number;
				break;
			}
			if (fresh.length > 1) break;
			await sleep(150);
		}
		return {
			platform,
			server,
			win,
			web,
			webPid,
			gpuPid,
			occlusion,
			occlusionState,
			keepAwake,
			info,
			evaluate,
			cleanup,
		};
	} catch (error) {
		cleanup();
		throw error;
	}
}
