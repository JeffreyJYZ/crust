/**
 * The darwin `testing.clickWindow` methods: the surface's size, and a real mouse down/up posted
 * through the window's own `sendEvent:`. The URL is read before and after, so the answer is a
 * navigation the surface made, not a claim that a click was "delivered".
 */

import { shim } from "@/platform/darwin/index";
import { navigationUnit, webviewText } from "@/platform/darwin/navigation-unit";
import type { WebviewFor } from "@/platform/darwin/webview-target";
import { darwinClickNative } from "./testing-click-native";
import type { ClickAdapter, TestingFailure } from "./testing-types";

/** How often the URL is re-read while waiting for the navigation to land. */
export const CLICK_POLL_MS = 25;

/** How long a click may take to change the URL before the answer says it did not. */
export const CLICK_NAV_TIMEOUT_MS = 800;

/** Resolve a label to a webview, raised as the code every command speaks. */
function resolve(web: WebviewFor, label: string | undefined, surfaces?: (label: string) => number | undefined): number {
	let view: number | null;
	try {
		view = web(label);
	} catch (error) {
		view = null;
	}
	if (view === null || view === 0) {
		// Fall back to a browser surface with the same label.
		const surface = surfaces && label ? surfaces(label) : undefined;
		if (surface) return surface;
		throw Object.assign(
			new Error("crust: testing.clickWindow needs a WKWebView and this window has none"),
			{ code: "unknown-window" },
		);
	}
	return view;
}

function unknown(label: string | undefined, error: unknown): TestingFailure {
	return {
		ok: false,
		code: "unknown-window",
		message: `crust: testing.clickWindow: no open window ${JSON.stringify(label ?? "")}: ${
			error instanceof Error ? error.message : String(error)
		}`,
	};
}

/** The page's own focus answer, read after the event; a page that cannot answer is false. */
async function hasFocus(
	evaluate: (label: string | undefined, source: string) => Promise<unknown>,
	label: string | undefined,
): Promise<boolean> {
	try {
		const raw = await evaluate(label, "JSON.stringify(document.hasFocus())");
		return JSON.parse(String(raw)) === true;
	} catch {
		return false;
	}
}

export function clickMethods(
	web: WebviewFor,
	evaluate: (label: string | undefined, source: string) => Promise<unknown>,
	surfaces?: (label: string) => number | undefined,
): ClickAdapter {
	return {
		windowBounds(label) {
			try {
				const view = resolve(web, label, surfaces);
				const symbols = shim().symbols;
				return {
					width: Number(symbols.shim_frame_num(view, 2) ?? 0),
					height: Number(symbols.shim_frame_num(view, 3) ?? 0),
				};
			} catch {
				return null;
			}
		},
		async clickWindow(label, x, y) {
			let view: number;
			try {
				view = resolve(web, label, surfaces);
			} catch (error) {
				return unknown(label, error);
			}
			const nav = navigationUnit().symbols;
			const before = webviewText(nav.crust_nav_url, view);
			const hit = Number(darwinClickNative().crust_click_hit_test(view, x, y) ?? 0);
			const hitView = hit ? String(shim().symbols.shim_class_name(hit) ?? "") : "";
			const hitIsTarget = hit === view;
			const posted = Number(darwinClickNative().crust_click_post(view, x, y) ?? 0) === 1;
			let after = before;
			if (posted) {
				const deadline = Date.now() + CLICK_NAV_TIMEOUT_MS;
				while (Date.now() < deadline) {
					await Bun.sleep(CLICK_POLL_MS);
					after = webviewText(nav.crust_nav_url, view);
					if (after !== before) break;
				}
			}
			return {
				ok: true,
				before,
				after,
				changed: posted && after !== before,
				hasFocus: await hasFocus(evaluate, label),
				hitView,
				hitIsTarget,
			};
		},
		async makeKey(label) {
			let view: number;
			try {
				view = resolve(web, label, surfaces);
			} catch (error) {
				return unknown(label, error) as any;
			}
			const native = darwinClickNative();
			const wasKey = Number(native.crust_click_is_key(view) ?? 0) === 1;
			Number(native.crust_click_make_key(view) ?? 0);
			const isKey = Number(native.crust_click_is_key(view) ?? 0) === 1;
			return { ok: true, wasKey, isKey };
		},
	};
}