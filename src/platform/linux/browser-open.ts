/**
 * The Linux `browser.open` construction and its exception cleanup, split from the adapter so one
 * file owns the whole create/register/load sequence and the release rule when a native call throws.
 */
import type { BrowserFailure, BrowserOpenInput } from "@/plugins/browser";
import { asFailure } from "@/plugins/browser-failures";
import type { Surface } from "@/plugins/browser-surfaces";
import { firstLoadAware, type NavigationDecisions } from "./browser-navigation.ts";
import type { LinuxBrowserPorts } from "./browser-ports.ts";
import { linuxBrowserStore } from "./browser-store.ts";

/** The embedded-surfaces lane adds `onNavigate`; keep this compiling if that lane has not merged. */
type NavigateInput = BrowserOpenInput & { onNavigate?: (url: string) => boolean };

export interface LinuxOpenDeps {
	port(): LinuxBrowserPorts;
	store: ReturnType<typeof linuxBrowserStore>["store"];
	decisions: NavigationDecisions;
	channel(): void;
}

export function openLinuxSurface(
	input: BrowserOpenInput,
	{ port, store, decisions, channel }: LinuxOpenDeps,
): { ok: true; label: string } | BrowserFailure {
	// Hoisted so the catch can release whatever the try allocated before it threw.
	let p: LinuxBrowserPorts | undefined;
	let web: bigint | undefined;
	let registered = false;
	try {
		p = port();
		const owner = p.owner(input.owner);
		if (owner === undefined)
			return asFailure(new Error("browser.open: no open window to host the surface"));
		web = p.newView();
		if (web === 0n) return asFailure(new Error("browser.open: WebKit refused a new view"));
		if (input.insets) {
			if (!p.insets(owner.box, web, input.insets)) {
				p.close(web);
				return asFailure(
					new Error("browser.open: the container refused the surface insets"),
				);
			}
		} else if (input.bounds) {
			if (!p.place(owner.box, web, input.bounds)) {
				p.close(web);
				return asFailure(new Error("browser.open: the container refused the rectangle"));
			}
		} else {
			p.close(web);
			return asFailure(new Error("browser.open: one of bounds or insets is required"));
		}
		// Register before any signal can fire: the sink finds a surface through the store, and
		// the first document can ask for a popup or capture before `load` even returns.
		const surface: Surface<bigint> = {
			label: input.label,
			web,
			owner: owner.label,
			onPopup: input.onPopup,
		};
		surface.ownerInstance = owner.win;
		store.set(surface);
		registered = true;
		const decide = (input as NavigateInput).onNavigate;
		if (decide !== undefined) decisions.set(input.label, firstLoadAware(input.url, decide));
		channel();
		// Three policies, installed before the first load: popups are refused, capture is
		// denied, and `decide-policy` gates every committed navigation.
		if (!p.watch(web) || !p.denyCapture(web) || !p.watchNav(web)) {
			store.delete(input.label);
			decisions.delete(input.label);
			p.close(web);
			return asFailure(new Error("browser.open: GTK refused the surface's signal handlers"));
		}
		if (!p.load(web, input.url)) {
			store.delete(input.label);
			decisions.delete(input.label);
			p.close(web);
			return asFailure(new Error(`browser.open: the surface could not load ${input.url}`));
		}
		return { ok: true, label: input.label };
	} catch (error) {
		// A native throw skips every explicit `close` below; release the view and undo the
		// registration here instead. A teardown failure must not replace the real error.
		try {
			if (registered) {
				store.delete(input.label);
				decisions.delete(input.label);
			}
			if (web !== undefined) p?.close(web);
		} catch {
			// Diagnostics only: the page already has a typed failure.
		}
		return asFailure(error);
	}
}
