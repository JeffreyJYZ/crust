/**
 * The Windows `browser.open` construction and its exception cleanup. One file owns the
 * child/surface/handler ordering and the release rule when a native call throws; the adapter keeps
 * the command wiring and the close path.
 */
import type { BrowserFailure, BrowserOpenInput } from "@/plugins/browser";
import { asFailure } from "@/plugins/browser-failures";
import type { SurfaceStore } from "@/plugins/browser-surfaces";
import type { NavigationDecisions } from "./browser-navigation.ts";
import type { WindowsBrowserPorts } from "./browser-ports.ts";
import { registerWindowsSurface } from "./browser-surface.ts";

/** What one surface is on this platform: its handle in the table, and the child window holding it. */
export interface WindowsSurface {
	handle: number;
	child: number;
}

export interface WindowsOpenDeps {
	port(): WindowsBrowserPorts;
	store: SurfaceStore<WindowsSurface>;
	decisions: NavigationDecisions;
	channel(): void;
}

export function openWindowsSurface(
	input: BrowserOpenInput,
	{ port, store, decisions, channel }: WindowsOpenDeps,
): { ok: true; label: string } | BrowserFailure {
	// Hoisted so the catch releases a child or a registered surface that a native throw
	// left behind; the explicit failure paths below still do their own teardown.
	let p: WindowsBrowserPorts | undefined;
	let cleanup: (() => void) | undefined;
	try {
		p = port();
		const owner = p.owner(input.owner);
		if (owner === undefined)
			return asFailure(new Error("browser.open: no open window to host the surface"));
		// Insets are resolved by the shim against the parent client area, so the child starts at a
		// placeholder and is placed by `set_insets` below; an absolute open uses its rectangle.
		const initial = input.bounds ?? { x: 0, y: 0, width: 1, height: 1 };
		const child = p.child(owner.hwnd, initial);
		if (child === 0)
			return asFailure(new Error("browser.open: Win32 refused the child window"));
		const releaseChild = () => {
			p?.release(child);
		};
		cleanup = releaseChild;
		if (input.insets) {
			if (p.insets(child, owner.hwnd, input.insets) !== 1) {
				releaseChild();
				cleanup = undefined;
				return asFailure(
					new Error("browser.open: the parent window refused the surface insets"),
				);
			}
		} else if (!input.bounds) {
			releaseChild();
			cleanup = undefined;
			return asFailure(new Error("browser.open: one of bounds or insets is required"));
		}
		const handle = p.surface(child, input.url);
		if (handle <= 0) {
			releaseChild();
			cleanup = undefined;
			return asFailure(new Error(`browser.open: the surface could not load ${input.url}`));
		}
		// Both subscriptions are required: no load state, and no popup WebView2 owns itself.
		const undo = registerWindowsSurface(
			store,
			decisions,
			input as BrowserOpenInput & { onNavigate?: (url: string) => boolean },
			{ handle, child },
			owner.label,
			releaseChild,
			owner.hwnd,
		);
		// From here on the surface is in the store: undo its registration as well.
		cleanup = undo;
		if (!p.watch(handle)) {
			undo();
			cleanup = undefined;
			return asFailure(new Error("browser.open: WebView2 refused the navigation handlers"));
		}
		if (!p.refusePopups(handle)) {
			undo();
			cleanup = undefined;
			return asFailure(new Error("browser.open: WebView2 refused the new-window handler"));
		}
		cleanup = undefined;
		channel();
		return { ok: true, label: input.label };
	} catch (error) {
		try {
			cleanup?.();
		} catch {
			// The native failure is the answer; a failed teardown must not hide it.
		}
		return asFailure(error);
	}
}
