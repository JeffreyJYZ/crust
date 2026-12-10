/**
 * The offscreen WKWebView a scene run measures: created at (-12000, -12000) in a window that is
 * ordered back and never shown, with the dev-only private occlusion selector applied so WebKit does
 * not suspend frames on a window ordered off every display. It orders, shows and activates nothing.
 */
import { perfNative } from "../../../../src/cli/perf/perf-native.ts";
import { S } from "../../../../src/platform/darwin/objc.ts";
import { shim } from "../../../../src/platform/darwin/shim-instance.ts";

export interface SceneView {
	win: number;
	web: number;
	occlusion: boolean;
	occlusionState: number;
	keepAwake: boolean;
}

/** `surface` is backing pixels; the window is created in points at scale 2. */
export function createSceneView(
	surfaceWidth: number,
	surfaceHeight: number,
): SceneView {
	const native = perfNative();
	const config = Number(shim().symbols.shim_webview_configuration() ?? 0);
	const web = Number(shim().symbols.shim_webview_new(config, 0, 0) ?? 0);
	const win = Number(
		shim().symbols.shim_window_new(
			-12000,
			-12000,
			Math.round(surfaceWidth / 2),
			Math.round(surfaceHeight / 2),
			0n,
			2n,
			0,
		) ?? 0,
	);
	if (!web || !win) throw new Error("webview or window creation failed");
	S.v1(win, "setContentView:", web);
	S.vb1(win, "setIgnoresMouseEvents:", 1);
	S.vq1(win, "setCollectionBehavior:", 1);
	const keepAwake = native.perf_keep_awake() === 1;
	const occlusion = native.perf_occlusion(web, 0) === 1;
	S.v1(win, "orderBack:", 0);
	if (!occlusion)
		throw new Error(
			"private occlusion selector absent: rAF would be suspended",
		);
	// Private AppKit state override, harness only: marks the window composited so WebKit does not
	// throttle frames for a window ordered back off every display.
	S.vb1(win, "_setOcclusionStateIsVisible:", 1);
	const occlusionState = Number(native.perf_occlusion_state(win));
	return { win, web, occlusion, occlusionState, keepAwake };
}
