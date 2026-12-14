import { CrustError } from "../bridge/errors";
import type { WebviewFor } from "@/platform/darwin/webview-target";

/**
 * Resolve a label to a `WKWebView *` for testing commands: a window label wins (today's
 * behaviour), and a label that names only a browser surface falls back to that surface's view.
 * A label naming neither keeps the window resolver's refusal, which lists the open windows.
 */
export function resolveTestingWebview(
	web: WebviewFor,
	surfaces: ((label: string) => number | undefined) | undefined,
	label: string | undefined,
): number {
	let view: number | null;
	let webError: CrustError | undefined;
	try {
		view = web(label);
	} catch (error) {
		if (error instanceof CrustError && error.code === "bad-request") {
			webError = error;
			view = null;
		} else {
			throw error;
		}
	}
	if ((view === null || view === 0) && surfaces && label) {
		const surface = surfaces(label);
		if (surface) view = surface;
	}
	if (view === null || view === 0) {
		if (webError) {
			throw Object.assign(new Error(webError.message), { code: "unknown-window" });
		}
		throw Object.assign(
			new Error("crust: testing needs a WKWebView and this window has none"),
			{ code: "unknown-window" },
		);
	}
	return view;
}
