/**
 * The browser adapter on the real runtime: two tabs by insets in child windows of the app's own
 * window, the plugin's gates in front of them, and Win32's own rectangles as the evidence.
 *
 * Proved here and nowhere else: a foreign origin is refused before any child exists; an inset child
 * is the parent's client area minus those margins, so it sits below the header; hiding and showing
 * it keeps it alive; a closed label is `not-found`; and a parent resize re-places it with no page
 * work. Not claimed: a picture (`capture` refuses on this platform) and a desktop popup.
 */
import { windowsBrowserAdapter } from "../../src/platform/windows/browser.ts";
import { realPorts, type WindowsBrowserPorts } from "../../src/platform/windows/browser-ports.ts";
import type { WindowsPlatform } from "../../src/platform/windows/index.ts";
import { createBrowserPlugin } from "../../src/plugins/browser.ts";
import type { Verdict } from "../e2e-harness.ts";

/** The surface's document, distinct from the app's own `about:blank` in title and address. */
export const BROWSER_TITLE = "crust browser surface";
/** The chrome the page would draw: a header, and 24/32 pt breathing room at the sides and bottom. */
export const BROWSER_INSETS = { top: 96, right: 24, bottom: 32, left: 24 };
/** How much the parent window grows, so the surface must grow by the same amount. */
export const BROWSER_GROWN = { width: 160, height: 120 };
/** A first WebView2 navigation starts its browser process; the title trails `NavigationCompleted`. */
const LOAD_MS = 20_000;
const SIZED_MS = 5_000;

/** Poll one read until it answers what was asked, or the deadline says it never did. */
async function until(read: () => boolean, ms: number): Promise<boolean> {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		if (read()) return true;
		await Bun.sleep(30);
	}
	return read();
}

/** Win32's client size of one HWND: what the controller is sized from. Component 2 is width. */
function client(platform: WindowsPlatform, hwnd: number): { width: number; height: number } {
	const shim = platform.shim();
	return {
		width: Number(shim?.shim_window_client_num(hwnd, 2) ?? 0),
		height: Number(shim?.shim_window_client_num(hwnd, 3) ?? 0),
	};
}
/** The window rect in screen points; the child's y is where the header ends. */
function frame(
	platform: WindowsPlatform,
	hwnd: number,
): { x: number; y: number; width: number; height: number } {
	const out = new Int32Array(4);
	platform.shim()?.shim_window_frame(hwnd, out);
	return { x: out[0] ?? 0, y: out[1] ?? 0, width: out[2] ?? 0, height: out[3] ?? 0 };
}
/** The rectangle an inset child must occupy: the parent's client area minus the four margins. */
function expect(box: { width: number; height: number }): { width: number; height: number } {
	return {
		width: box.width - BROWSER_INSETS.left - BROWSER_INSETS.right,
		height: box.height - BROWSER_INSETS.top - BROWSER_INSETS.bottom,
	};
}
/** The adapter driven through the plugin as a page drives it; the ports are wrapped to keep the HWND. */
async function proveBrowser(platform: WindowsPlatform): Promise<{ ok: boolean; detail: string }> {
	const server = Bun.serve({
		port: 0,
		fetch: () =>
			new Response(`<title>${BROWSER_TITLE}</title><p>surface</p>`, {
				headers: { "content-type": "text/html; charset=utf-8" },
			}),
	});
	const origin = `http://127.0.0.1:${server.port}`;
	const ports = realPorts();
	const children: number[] = [];
	const wrapped: WindowsBrowserPorts = {
		...ports,
		child: (parent, bounds) => {
			const child = ports.child(parent, bounds);
			children.push(child);
			return child;
		},
	};
	const plugin = createBrowserPlugin({ origins: [origin] }, windowsBrowserAdapter(wrapped));
	// No popup happens in this fixture page, so no event reaches a stream; the popup path is proved
	// by the adapter's unit tests and by the shim's own check in `scripts/windows/surfaces.ts`.
	const ctx = { emit: () => {} };
	const shim = platform.shim();
	const parent = platform.nativeWindow("smoke") ?? 0;
	// The pump dispatches WebView2's own events, and `WM_SIZE`, so a load and a resize settle.
	platform.pump(8);
	try {
		if (parent <= 0) return { ok: false, detail: "the smoke window has no HWND" };
		const refused = plugin.commands.open(
			{ label: "evil", url: "https://not-allowed.test/", insets: BROWSER_INSETS },
			ctx,
		);
		if (refused.ok || refused.code !== "bad-request")
			return {
				ok: false,
				detail: `a foreign origin was not refused: ${JSON.stringify(refused)}`,
			};
		if (children.length !== 0)
			return { ok: false, detail: "a refused origin still created a child window" };

		const first = plugin.commands.open(
			{ label: "tab-1", url: `${origin}/`, insets: BROWSER_INSETS },
			ctx,
		);
		const second = plugin.commands.open(
			{ label: "tab-2", url: `${origin}/`, insets: BROWSER_INSETS },
			ctx,
		);
		if (!first.ok || !second.ok || Number(children.length) !== 2)
			return { ok: false, detail: "two inset tabs did not open two child windows" };
		const child = children[0] ?? 0;
		if (child === 0) return { ok: false, detail: "the adapter created no child window" };
		const titled = await until(() => {
			const read = plugin.commands.state({ label: "tab-1" }, ctx);
			return "title" in read && read.title === BROWSER_TITLE && !read.loading;
		}, LOAD_MS);
		const state = plugin.commands.state({ label: "tab-1" }, ctx);
		if (!titled || !("title" in state))
			return {
				ok: false,
				detail: `the surface never titled itself: ${JSON.stringify(state)}`,
			};
		const box1 = client(platform, parent);
		const fitted = await until(() => {
			const rect = client(platform, child);
			return rect.width === expect(box1).width && rect.height === expect(box1).height;
		}, SIZED_MS);
		const before = client(platform, child);
		const childY = frame(platform, child).y;
		const parentY = frame(platform, parent).y;
		const hidden = plugin.commands.update({ label: "tab-1", visible: false }, ctx);
		const shown = plugin.commands.update({ label: "tab-1", visible: true }, ctx);
		const closed2 = plugin.commands.close({ label: "tab-2" }, ctx);
		const gone2 = plugin.commands.state({ label: "tab-2" }, ctx);
		const live = Number(shim?.shim_webview_live() ?? 0);
		// Grow the parent, keep its origin: WM_SIZE re-places the inset child at the same margins.
		const own = frame(platform, parent);
		const resized =
			shim?.shim_window_set_frame(
				parent,
				own.x,
				own.y,
				own.width + BROWSER_GROWN.width,
				own.height + BROWSER_GROWN.height,
			) === 1;
		const grew = await until(() => {
			const box = client(platform, parent);
			const rect = client(platform, child);
			return (
				rect.width === expect(box).width &&
				rect.height === expect(box).height &&
				rect.height === before.height + BROWSER_GROWN.height
			);
		}, SIZED_MS);
		const box2 = client(platform, parent);
		const after = client(platform, child);
		const stayed = frame(platform, child).y === childY;
		const closed = plugin.commands.close({ label: "tab-1" }, ctx);
		const gone = plugin.commands.state({ label: "tab-1" }, ctx);
		const size = (r: { width: number; height: number }) => `${r.width}x${r.height}`;
		const detail =
			`refused a foreign origin; "${state.title}" from ${state.url}; ${live} surface(s) live; ` +
			`parent ${size(box1)} → ${size(box2)} for +${BROWSER_GROWN.width}x${BROWSER_GROWN.height}; ` +
			`child ${size(before)} → ${size(after)}, its top ${childY - parentY}pt below the window's ` +
			`and unmoved by the grow; hide ${JSON.stringify(hidden)} show ${JSON.stringify(shown)}; ` +
			`close tab-2 ${JSON.stringify(closed2)} then ${JSON.stringify(gone2)}; ` +
			`close tab-1 ${JSON.stringify(closed)} then ${JSON.stringify(gone)}`;
		return {
			ok:
				fitted &&
				before.width === expect(box1).width &&
				before.height === expect(box1).height &&
				childY - parentY >= BROWSER_INSETS.top &&
				hidden.ok &&
				shown.ok &&
				closed2.ok &&
				"code" in gone2 &&
				gone2.code === "not-found" &&
				live === 2 &&
				resized &&
				grew &&
				after.width === expect(box2).width &&
				after.height === expect(box2).height &&
				stayed &&
				closed.ok &&
				"code" in gone &&
				gone.code === "not-found",
			detail,
		};
	} finally {
		platform.stopPump();
		server.stop(true);
	}
}
/** The smoke's line for this proof, kept here so `windows-smoke.ts` stays under the cap. */
export async function checkBrowser(verdict: Verdict, platform: WindowsPlatform): Promise<void> {
	const result = await proveBrowser(platform);
	verdict.check("browser", result.ok, result.detail);
}
