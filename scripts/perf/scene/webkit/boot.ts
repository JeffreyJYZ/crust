/**
 * Boot one offscreen WKWebView for the complex-scene probe: 1800x1280 points at scale 2, window at
 * (-12000, -12000), `orderBack`, never front, never activated. The same dev-only private occlusion
 * selector as `scripts/perf/limit/boot.ts` keeps WebKit from suspending frames on a window ordered
 * off every display; without it rAF never runs and latency and paced modes cannot be measured.
 *
 * The page reports through this server, not the evaluate return value: the bridge does not await a
 * promise, so a 600-frame run that yields between chunks would otherwise answer `null`. A result
 * POST wakes the waiter directly; there is no polling loop.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { cstr, S } from "../../../../src/platform/darwin/objc.ts";
import { DarwinPlatform } from "../../../../src/platform/darwin/platform.ts";
import { shim } from "../../../../src/platform/darwin/shim-instance.ts";
import { setTestingActivation } from "../../../../src/plugins/activation-policy.ts";
import { darwinTestingAdapter } from "../../../../src/plugins/testing-darwin.ts";
import { webkitNow } from "../../frame/proc.ts";
import { createResultChannel, type ResultChannel } from "./results.ts";
import { createSceneView } from "./webview.ts";

const sleep = (ms: number): Promise<void> =>
	new Promise((done) => setTimeout(done, ms));

export const WINDOW_POINTS = { width: 1800, height: 1280 } as const;

export interface SceneBoot {
	platform: DarwinPlatform;
	win: number;
	web: number;
	webPid: number;
	gpuPid: number | null;
	occlusion: boolean;
	occlusionState: number;
	keepAwake: boolean;
	info: string;
	evaluate(script: string): Promise<string>;
	results(): unknown[];
	waitFor(count: number, deadlineMs: number): Promise<unknown[]>;
	cleanup(): void;
}

export interface Surface {
	/** Backing pixels of the whole render target. */
	width: number;
	height: number;
}

export async function bootScene(
	publicDir: string,
	frame0Path: string,
	surface: Surface = { width: 3600, height: 2560 },
	options: {
		at?: { x: number; y: number };
		holdOcclusion?: boolean;
		front?: boolean;
	} = {},
): Promise<SceneBoot> {
	setTestingActivation("never");
	const webkitBefore = webkitNow();
	const channel: ResultChannel = createResultChannel();
	const push = channel.push;
	await mkdir(dirname(frame0Path), { recursive: true });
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
			idleTimeout: 0,
			async fetch(request) {
				const url = new URL(request.url);
				if (request.method === "POST") {
					if (url.pathname === "/__result") {
						push(JSON.parse(await request.text()));
						return Response.json({ ok: true });
					}
					if (url.pathname === "/__frame0") {
						const bytes = new Uint8Array(await request.arrayBuffer());
						await writeFile(frame0Path, bytes);
						push({ mode: "frame0", row: { bytes: bytes.length } });
						return Response.json({ ok: true });
					}
					return new Response("not found", { status: 404 });
				}
				const path = url.pathname;
				const file = `${publicDir}${path === "/" ? "/frame.html" : path}`;
				if (!file.startsWith(publicDir))
					return new Response("not found", { status: 404 });
				return new Response(Bun.file(file));
			},
		});
		platform = new DarwinPlatform({
			appName: "crust-scene-webkit",
			activate: options.front === true ? "always" : "never",
		});
		await platform.start();
		platform.pump(16);
		const view = createSceneView(
			surface.width,
			surface.height,
			options.at ?? { x: -12000, y: -12000 },
			options.holdOcclusion !== false,
			options.front === true,
		);
		if (options.front === true) platform.activateOnce();
		win = view.win;
		web = view.web;
		const { keepAwake, occlusion, occlusionState } = view;
		const target = `http://127.0.0.1:${server.port}/frame.html?w=${surface.width}&h=${surface.height}`;
		if (!Number(shim().symbols.shim_webview_load(web, cstr(target)) ?? 0))
			throw new Error(`webview load failed for ${target}`);
		const adapter = darwinTestingAdapter(() => web);
		const evaluate = async (script: string): Promise<string> =>
			String(await adapter.evaluate(undefined, script));
		const readyBy = performance.now() + 10_000;
		let info = "";
		while (performance.now() < readyBy) {
			try {
				const text = await evaluate(
					"window.__scene ? window.__scene.info() : ''",
				);
				if (text.includes('"ready":true')) {
					info = text;
					break;
				}
				if (
					text.includes('"error":') &&
					!text.includes('"error":null')
				)
					throw new Error(`page failed to bind: ${text}`);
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
		const waitFor = channel.waitFor;
		return {
			platform,
			win,
			web,
			webPid,
			gpuPid,
			occlusion,
			occlusionState,
			keepAwake,
			info,
			evaluate,
			results: channel.received,
			waitFor,
			cleanup,
		};
	} catch (error) {
		cleanup();
		throw error;
	}
}
