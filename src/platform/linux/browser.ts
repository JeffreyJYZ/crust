/**
 * The Linux half of `crust:browser`: a second `WebKitWebView` placed over the app's page inside the
 * host window's overlay container, at the rectangle the caller reserved.
 *
 * Three things decide this module's shape.
 * - **The container is the window's, not the surface's.** `41_container.c` gives every window one
 *   `GtkOverlay`, whose main child is the app's own page; a surface is an overlay child, so a resize
 *   and a move are the same `place` call and the app's page keeps filling the window.
 * - **The two policies are signals.** `create` refuses a new view and reports its URL, and
 *   `permission-request` denies capture, the same two rules darwin installs in a `WKUIDelegate`.
 * - **Its own view means its own state.** The per-view records in `32_view_state.c` are keyed by the
 *   handle, so `state` answers for this surface while the app's page loads beside it.
 *
 * There is no picture: WebKitGTK's `get_snapshot` answers a cairo surface this layer cannot encode,
 * so `capture` names the call it is missing rather than screenshotting the screen.
 */
import type { JSCallback } from "bun:ffi";
import type {
	BrowserAdapter,
	BrowserBounds,
	BrowserCapture,
	BrowserFailure,
	BrowserOpenInput,
	BrowserState,
	BrowserUpdate,
} from "@/plugins/browser";
import { asFailure } from "@/plugins/browser-failures";
import { type NotImplemented, notImplemented } from "@/plugins/define";
import { NavigationDecisions, navigationAllowed, navigationChannel } from "./browser-navigation.ts";
import { openLinuxSurface } from "./browser-open.ts";
import { type LinuxBrowserPorts, realPorts } from "./browser-ports";
import { linuxBrowserStore } from "./browser-store.ts";

export type { LinuxBrowserPorts } from "./browser-ports";

export function linuxBrowserAdapter(ports?: LinuxBrowserPorts): BrowserAdapter {
	/** One callback for this adapter: C keeps a single function pointer. */
	let sink: JSCallback | undefined;
	const decisions = new NavigationDecisions();
	let live: LinuxBrowserPorts | undefined = ports;
	const port = (): LinuxBrowserPorts => (live ??= realPorts());
	const { store, release } = linuxBrowserStore(port, decisions);

	/** Install the one sink for refused windows (kind 0) and decide-policy (kind 1). */
	const channel = (): void => {
		if (sink !== undefined) return;
		sink = navigationChannel({
			find: (web) => store.values().find((entry) => entry.web === web),
			labelOf: (surface) => surface.label,
			// C keeps each kind's URI in its own buffer, so one commit cannot erase another URL.
			urlOf: (kind) => (kind === 0 ? port().popupUrl() : port().decisionUrl()),
			decide: (label) => decisions.get(label),
			onPopup: (surface, url) => surface.onPopup?.(url),
			setSink: (pointer) => {
				port().sink(pointer);
				port().decisionSink(pointer);
			},
		});
	};

	return {
		open(input: BrowserOpenInput): { ok: true; label: string } | BrowserFailure {
			if (store.has(input.label)) {
				return {
					ok: false,
					code: "bad-request",
					message: `browser.open: a surface called ${JSON.stringify(input.label)} is already open`,
				};
			}
			return openLinuxSurface(input, { port, store, decisions, channel });
		},
		navigate(label: string, url: string): { ok: true; loaded: boolean } | BrowserFailure {
			const surface = store.mine(label, release);
			if ("ok" in surface) return surface;
			try {
				// The same decision the `decide-policy` signal uses. A refused target never reaches
				// WebKit: the surface stays on its previous URL, silently.
				if (!navigationAllowed(decisions.get(label), url))
					return { ok: true, loaded: false };
				return { ok: true, loaded: port().navigate(surface.web, url) };
			} catch (error) {
				return asFailure(error);
			}
		},
		back(label: string): { ok: true; moved: boolean } | BrowserFailure {
			const surface = store.mine(label, release);
			if ("ok" in surface) return surface;
			try {
				return { ok: true, moved: port().goBack(surface.web) };
			} catch (error) {
				return asFailure(error);
			}
		},
		forward(label: string): { ok: true; moved: boolean } | BrowserFailure {
			const surface = store.mine(label, release);
			if ("ok" in surface) return surface;
			try {
				return { ok: true, moved: port().goForward(surface.web) };
			} catch (error) {
				return asFailure(error);
			}
		},
		state(label: string): (BrowserState & { ok: true }) | BrowserFailure | null {
			const surface = store.mine(label, release);
			if ("ok" in surface) return surface;
			try {
				return { ok: true, ...port().state(surface.web) };
			} catch (error) {
				return asFailure(error);
			}
		},
		setBounds(label: string, bounds: BrowserBounds): { ok: true } | BrowserFailure {
			const surface = store.mine(label, release);
			if ("ok" in surface) return surface;
			try {
				const owner = port().owner(surface.owner);
				if (owner === undefined)
					return {
						ok: false,
						code: "not-found",
						message: "browser: the host window closed",
					};
				if (!port().place(owner.box, surface.web, bounds)) {
					return asFailure(
						new Error("browser.setBounds: the container refused the rectangle"),
					);
				}
				return { ok: true };
			} catch (error) {
				return asFailure(error);
			}
		},
		update(label: string, patch: BrowserUpdate): { ok: true } | BrowserFailure {
			const surface = store.mine(label, release);
			if ("ok" in surface) return surface;
			try {
				const p = port();
				const owner = p.owner(surface.owner);
				if (owner === undefined)
					return {
						ok: false,
						code: "not-found",
						message: "browser: the host window closed",
					};
				if (patch.insets) {
					if (!p.insets(owner.box, surface.web, patch.insets))
						return asFailure(
							new Error("browser.update: the container refused the insets"),
						);
				} else if (patch.bounds) {
					if (!p.place(owner.box, surface.web, patch.bounds))
						return asFailure(
							new Error("browser.update: the container refused the rectangle"),
						);
				}
				if (patch.visible !== undefined) p.visible(surface.web, patch.visible);
				return { ok: true };
			} catch (error) {
				return asFailure(error);
			}
		},
		close(label: string): { ok: true; closed: true } | BrowserFailure {
			return store.close(label, release);
		},
		async capture(
			label: string,
		): Promise<(BrowserCapture & { ok: true }) | BrowserFailure | NotImplemented> {
			const surface = store.mine(label, release);
			if ("ok" in surface) return surface;
			return notImplemented(
				"browser.capture needs the surface's own render, and WebKitGTK's get_snapshot answers " +
					"a cairo surface this layer cannot encode",
				"webkit_web_view_get_snapshot",
			);
		},
		external(url: string): { opened: boolean; reason?: string } {
			try {
				const outcome = port().opener(url);
				return outcome.status === 0
					? { opened: true }
					: { opened: false, reason: outcome.reason };
			} catch (error) {
				return { opened: false, reason: asFailure(error).message };
			}
		},
	};
}
