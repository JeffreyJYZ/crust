/**
 * Boot one offscreen WKWebView for the limit probe at 1800x1280 points on a 2x backing, so the
 * canvas drawing buffer is 3600x2560. Same offscreen recipe as `scripts/perf/frame/boot.ts`: window
 * at (-12000, -12000), `orderBack`, never front, never `activate`, and the two dev-only private
 * selectors that keep WebKit from suspending frames on a window ordered off every display.
 */
import { perfNative } from "../../../src/cli/perf/perf-native.ts";
import { cstr, S } from "../../../src/platform/darwin/objc.ts";
import { DarwinPlatform } from "../../../src/platform/darwin/platform.ts";
import { shim } from "../../../src/platform/darwin/shim-instance.ts";
import { setTestingActivation } from "../../../src/plugins/activation-policy.ts";
import { darwinTestingAdapter } from "../../../src/plugins/testing-darwin.ts";
import { webkitNow } from "../frame/proc.ts";

const sleep = (ms: number): Promise<void> =>
	new Promise((done) => setTimeout(done, ms));

export const WINDOW_POINTS = { width: 1800, height: 1280 } as const;

export interface LimitBoot {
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

export async function bootLimit(publicDir: string): Promise<LimitBoot> {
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
			appName: "crust-webkit-limit",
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
				WINDOW_POINTS.width,
				WINDOW_POINTS.height,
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
				"private occlusion selector absent: frames would be suspended",
			);
		S.vb1(window, "_setOcclusionStateIsVisible:", 1);
		const occlusionState = Number(native.perf_occlusion_state(window));
		const url = `http://127.0.0.1:${server.port}/frame.html`;
		if (!Number(shim().symbols.shim_webview_load(web, cstr(url)) ?? 0))
			throw new Error(`webview load failed for ${url}`);
		const adapter = darwinTestingAdapter(() => web);
		const evaluate = async (script: string): Promise<string> =>
			String(await adapter.evaluate(undefined, script));
		const readyBy = performance.now() + 10_000;
		let info = "";
		while (performance.now() < readyBy) {
			try {
				const text = await evaluate(
					"window.__limit ? window.__limit.info() : ''",
				);
				if (text.includes('"ready":true')) {
					info = text;
					break;
				}
				if (
					text.includes('"error":') &&
					!text.includes('"error":null')
				) {
					throw new Error(`page failed to bind: ${text}`);
				}
			} catch (error) {
				if (
					error instanceof Error &&
					error.message.startsWith("page failed")
				)
					throw error;
			}
			await sleep(150);
		}
		if (info === "") throw new Error("page never became ready");
		await sleep(400);
		const webPid = Number(S.q0(web, "_webProcessIdentifier"));
		let gpuPid: number | null = null;
		const gpuBy = performance.now() + 3000;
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
