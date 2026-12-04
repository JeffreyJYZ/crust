/**
 * The browser adapter on real GTK: a local page the surface loads, the plugin's gates in front of
 * it, and two tabs placed by insets in the window's container.
 *
 * The facts only a window gives: a foreign origin is refused before any view exists; an allowed one
 * opens and its remote document's title is what `state` answers; a surface placed by insets is
 * allocated the container minus those margins, so it sits below the header; hiding and showing it
 * keeps it alive; a closed label is `not-found`; and a window resize re-resolves the margins with
 * no page work, which is the whole reason insets exist.
 *
 * What it does not claim: a picture (`capture` refuses by name on this platform), and a popup handed
 * to the desktop — a runner has no browser to hand one to.
 */

import { linuxBrowserAdapter } from "../../src/platform/linux/browser.ts";
import type { LinuxBrowserPorts } from "../../src/platform/linux/browser-ports.ts";
import { realPorts } from "../../src/platform/linux/browser-ports.ts";
import type { LinuxProofShim, LinuxShim } from "../../src/platform/linux/shim-ffi.ts";
import { readAllocation } from "./proof-layout.ts";
import { createBrowserPlugin } from "../../src/plugins/browser.ts";
import type { NativeWindow } from "../../src/platform/linux/backend.ts";
import { waitFor } from "./proof-eval.ts";
import type { Step } from "./proof-steps.ts";

/** The surface's document, distinct from the app's own page in title and address. */
export const BROWSER_TITLE = "crust browser surface";
/** The chrome the page would draw: a header, and 24/32 pt breathing room at the sides and bottom. */
export const INSETS = { top: 96, right: 24, bottom: 32, left: 24 };
/** How much the window grows, so the surface must grow by the same amount. */
export const GROWN = { width: 160, height: 120 };

/** A first load starts WebKit's own processes; the title trails FINISHED by an iteration. */
const LOAD_MS = 20_000;
const ALLOC_MS = 5_000;

/** Poll one read until it answers what was asked, or the deadline says it never did. */
async function until(read: () => boolean, ms: number): Promise<boolean> {
	return waitFor(read, ms);
}

/**
 * The adapter, driven through the plugin exactly as a page drives it. The ports are the real ones,
 * wrapped so this proof knows the `WebKitWebView *` the adapter created and can read GTK's allocation
 * for it — the adapter deliberately keeps its views to itself.
 */
export async function browserStep(
	shim: LinuxShim & LinuxProofShim,
	app: NativeWindow,
): Promise<Step> {
	const server = Bun.serve({
		port: 0,
		fetch: () =>
			new Response(`<title>${BROWSER_TITLE}</title><p>surface</p>`, {
				headers: { "content-type": "text/html; charset=utf-8" },
			}),
	});
	const origin = `http://127.0.0.1:${server.port}`;
	const ports = realPorts();
	const created: bigint[] = [];
	const wrapped: LinuxBrowserPorts = {
		...ports,
		insets: (box, web, insets) => {
			created.push(web);
			return ports.insets(box, web, insets);
		},
		place: (box, web, bounds) => {
			if (!created.includes(web)) created.push(web);
			return ports.place(box, web, bounds);
		},
	};
	const plugin = createBrowserPlugin({ origins: [origin] }, linuxBrowserAdapter(wrapped));
	const ctx = { emit: () => {} };
	try {
		const refused = plugin.commands.open(
			{ label: "evil", url: "https://not-allowed.test/", insets: INSETS },
			ctx,
		) as { ok: boolean; code?: string };
		if (refused.ok || refused.code !== "bad-request")
			return {
				ok: false,
				detail: `a foreign origin was not refused: ${JSON.stringify(refused)}`,
			};
		if (created.length !== 0)
			return { ok: false, detail: "a refused origin still created a view" };

		const first = plugin.commands.open(
			{ label: "tab-1", url: `${origin}/`, insets: INSETS },
			ctx,
		);
		const second = plugin.commands.open(
			{ label: "tab-2", url: `${origin}/`, insets: INSETS },
			ctx,
		);
		if (!("ok" in first) || first.ok !== true || !("ok" in second) || second.ok !== true)
			return {
				ok: false,
				detail: `open refused: ${JSON.stringify(first)} / ${JSON.stringify(second)}`,
			};
		const web = created[0];
		if (web === undefined || Number(created.length) !== 2)
			return { ok: false, detail: `the adapter created ${created.length} view(s), not 2` };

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

		// A surface placed by insets is the container minus its margins: the height lost is the
		// header and the bottom margin, which is what "sits below the chrome" means in points.
		const expect = (box: { width: number; height: number }) => ({
			width: box.width - INSETS.left - INSETS.right,
			height: box.height - INSETS.top - INSETS.bottom,
		});
		const box1 = readAllocation(shim, app.box);
		const fitted = await until(() => {
			const rect = readAllocation(shim, web);
			return rect.width === expect(box1).width && rect.height === expect(box1).height;
		}, ALLOC_MS);
		const before = readAllocation(shim, web);

		const hidden = plugin.commands.update({ label: "tab-1", visible: false }, ctx);
		const shown = plugin.commands.update({ label: "tab-1", visible: true }, ctx);
		const closed2 = plugin.commands.close({ label: "tab-2" }, ctx);
		const gone2 = plugin.commands.state({ label: "tab-2" }, ctx);

		// The window grows; GTK re-resolves the overlay margins with no handler and no page call.
		const target = { width: box1.width + GROWN.width, height: box1.height + GROWN.height };
		const resized = shim.shim_window_resize?.(app.win, target.width, target.height) === 1;
		const grew = await until(() => {
			const box = readAllocation(shim, app.box);
			const rect = readAllocation(shim, web);
			return (
				box.width === target.width &&
				box.height === target.height &&
				rect.width === expect(box).width &&
				rect.height === expect(box).height
			);
		}, ALLOC_MS);
		const box2 = readAllocation(shim, app.box);
		const after = readAllocation(shim, web);
		const closed = plugin.commands.close({ label: "tab-1" }, ctx);
		const gone = plugin.commands.state({ label: "tab-1" }, ctx);
		const rect = (r: { width: number; height: number }) => `${r.width}x${r.height}`;
		const detail =
			`refused a foreign origin; "${state.title}" from ${state.url}; ` +
			`container ${rect(box1)} → ${rect(box2)} for a +${GROWN.width}x${GROWN.height} window; ` +
			`surface ${rect(before)} → ${rect(after)} with ${INSETS.top} above and ${INSETS.bottom} below; ` +
			`hide ${JSON.stringify(hidden)} show ${JSON.stringify(shown)}; ` +
			`close tab-2 ${JSON.stringify(closed2)} then ${JSON.stringify(gone2)}; ` +
			`close tab-1 ${JSON.stringify(closed)} then ${JSON.stringify(gone)}`;
		return {
			ok:
				Number(created.length) === 2 &&
				fitted &&
				before.width === expect(box1).width &&
				before.height === expect(box1).height &&
				hidden.ok &&
				shown.ok &&
				closed2.ok &&
				"code" in gone2 &&
				gone2.code === "not-found" &&
				resized &&
				grew &&
				after.width === expect(box2).width &&
				after.height === expect(box2).height &&
				closed.ok &&
				"code" in gone &&
				gone.code === "not-found",
			detail,
		};
	} finally {
		server.stop(true);
	}
}
