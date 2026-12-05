/**
 * `crust:browser` — an embedded webview surface inside one of the app's windows.
 *
 * The surface is **not** the app's page and not the app's webview: it loads remote content from its
 * own `WKWebViewConfiguration`, so it carries no bridge token, no `window.crust`, and no grant
 * table of its own. Two gates therefore sit here, in the plugin, before any native call:
 * `http(s)` only, and only an origin `browser.origins` names. A URL refused by either never
 * becomes a load.
 *
 * `target=_blank` and `window.open` never become a second webview. The platform's new-window
 * delegate refuses the request and reports the URL here; the plugin re-checks the origin and hands
 * an allowed one to the system opener, so the app decides what a click means rather than WebKit.
 *
 * Nothing here throws: a bad argument or a refused send is a plain object the page can read.
 */
import type { BrowserConfig } from "@/config";
import { readBounds, readGeometry, readText } from "./browser-args";
import { absent, guarded } from "./browser-failures";
import { originPolicy } from "./browser-origin";
import { surfaceOwnership } from "./browser-ownership";
import { popupReporter } from "./browser-popup";
import { type Captured, captureCommand } from "./browser-capture";
import { type Updated, updateCommand } from "./browser-update";
import { type Historied, backCommand, forwardCommand } from "./browser-history";
import type {
	BrowserAdapter,
	BrowserBounds,
	BrowserCapture,
	BrowserFailure,
	BrowserOpenInput,
	BrowserState,
} from "./browser-types";
import {
	definePlugin,
	type NotImplemented,
	notImplemented,
	type PluginContext,
	type PluginDefinition,
} from "./define";

export type { BrowserPopupEvent } from "./browser-popup";
export type {
	BrowserAdapter,
	BrowserBounds,
	BrowserCapture,
	BrowserExternalOutcome,
	BrowserFailure,
	BrowserInsets,
	BrowserOpenInput,
	BrowserState,
	BrowserUpdate,
} from "./browser-types";

type Opened = { ok: true; label: string } | BrowserFailure;
type Navigated = { ok: true; loaded: boolean } | BrowserFailure;
type Stated = (BrowserState & { ok: true }) | BrowserFailure;
type BoundsAnswer = { ok: true } | BrowserFailure;
type Closed = { ok: true; closed: true } | BrowserFailure;

export function createBrowserPlugin(
	config?: BrowserConfig,
	adapter?: BrowserAdapter,
): PluginDefinition<
	"browser",
	{
		open: (args: unknown, ctx: PluginContext) => Opened | NotImplemented;
		navigate: (args: unknown, ctx: PluginContext) => Navigated | NotImplemented;
		back: (args: unknown, ctx: PluginContext) => Historied | NotImplemented;
		forward: (args: unknown, ctx: PluginContext) => Historied | NotImplemented;
		state: (args: unknown, ctx: PluginContext) => Stated | NotImplemented;
		setBounds: (args: unknown, ctx: PluginContext) => BoundsAnswer | NotImplemented;
		update: (args: unknown, ctx: PluginContext) => Updated | NotImplemented;
		close: (args: unknown, ctx: PluginContext) => Closed | NotImplemented;
		capture: (args: unknown, ctx: PluginContext) => Promise<Captured | NotImplemented>;
	}
> {
	const policy = originPolicy(config);
	// Which window opened which surface label, so a command cannot be aimed at another window's.
	const owned = surfaceOwnership();
	const mine = (
		label: string,
		ctx: PluginContext,
		command: string,
	): BrowserFailure | undefined =>
		owned.allowed(label, ctx.owner, ctx.pageId) ? undefined : absent(label, command);
	const missing = (command: string): NotImplemented =>
		notImplemented(
			`browser.${command} needs an embedded webview surface, which this platform does not ` +
				"provide; crust builds it on macOS (WKWebView), Windows (WebView2) and Linux " +
				"(WebKitGTK)",
			"WKWebView, WebView2 or WebKitGTK",
		);

	return definePlugin({
		name: "browser",
		commands: {
			/** Create one surface in the caller's window. `browser:open` is its own capability action. */
			open: (args: unknown, ctx: PluginContext): Opened | NotImplemented => {
				if (!adapter) return missing("open");
				const label = readText(args, "label", "open");
				if (typeof label !== "string") return label;
				const url = readText(args, "url", "open");
				if (typeof url !== "string") return url;
				// A relative URL resolves against the validated origin first, and the origin
				// check runs on the resolved URL — so an escape is refused by the same decision.
				const resolved = policy.resolve(url, "open", ctx.origin);
				if (!resolved.ok) return resolved.failure;
				const target = resolved.value.url;
				const geometry = readGeometry(args, "open");
				if ("ok" in geometry) return geometry;

				const onPopup = popupReporter(label, ctx, adapter, policy);
				// One decision per surface, bound to the same policy the entry checks used. A page can
				// navigate itself after `open`, so the platform must call this on every commit and
				// redirect, not just on the URL we loaded first.
				const onNavigate = (target: string): boolean =>
					policy.refusal(target, "navigate", ctx.origin) === undefined;

				const input: BrowserOpenInput = {
					label,
					url: target,
					...geometry,
					// `ctx.owner` is the label bound to the presenting credential and the only source
					// for ownership. `ctx.window` is the page's routing hint, so a body can name any
					// open window; falling back to it let a page place a surface over a window it does
					// not own (B5). A direct host call has no credential and therefore no owner, and
					// the platform's resolver then uses its own default window — which is the host's
					// decision to make, not something a page can borrow.
					...(ctx.owner === undefined ? {} : { owner: ctx.owner }),
					onPopup,
					onNavigate,
				};
				const answer = guarded(() => adapter.open(input));
				// Claim after the adapter accepted it: a refused open owns nothing, and a claim made
				// before would leave a stale owner for a label the surface never took.
				if (answer.ok) owned.claim(label, ctx.owner);
				return answer;
			},
			/** Point one surface at another allowlisted origin, in place. */
			navigate: (args: unknown, ctx: PluginContext): Navigated | NotImplemented => {
				const label = readText(args, "label", "navigate");
				if (typeof label !== "string") return label;
				const refusal = mine(label, ctx, "navigate");
				if (refusal) return refusal;
				const url = readText(args, "url", "navigate");
				if (typeof url !== "string") return url;
				const resolved = policy.resolve(url, "navigate", ctx.origin);
				if (!resolved.ok) return resolved.failure;
				if (!adapter) return missing("navigate");
				return guarded(() => adapter.navigate(label, resolved.value.url));
			},
			/** Step one surface back through its own history. */
			back: backCommand({ adapter, mine, missing }),
			/** Step one surface forward through its own history. */
			forward: forwardCommand({ adapter, mine, missing }),
			/** The address, title and history flags at this moment. */
			state: (args: unknown, ctx: PluginContext): Stated | NotImplemented => {
				const label = readText(args, "label", "state");
				if (typeof label !== "string") return label;
				const refusal = mine(label, ctx, "state");
				if (refusal) return refusal;
				if (!adapter) return missing("state");
				const answer = guarded(() => adapter.state(label));
				return answer === null ? absent(label, "state") : answer;
			},
			/** Move and resize the rectangle the app reserves; the app owns re-applying it on resize. */
			setBounds: (args: unknown, ctx: PluginContext): BoundsAnswer | NotImplemented => {
				const label = readText(args, "label", "setBounds");
				if (typeof label !== "string") return label;
				const refusal = mine(label, ctx, "setBounds");
				if (refusal) return refusal;
				const bounds = readBounds(args, "setBounds");
				if ("ok" in bounds) return bounds;
				if (!adapter) return missing("setBounds");
				return guarded(() => adapter.setBounds(label, bounds));
			},
			/** Change one surface in place: either geometry form, and whether it is drawn. */
			update: updateCommand({ adapter, mine, missing }),
			/** Tear the surface down; the app's own window stays. */
			close: (args: unknown, ctx: PluginContext): Closed | NotImplemented => {
				const label = readText(args, "label", "close");
				if (typeof label !== "string") return label;
				const refusal = mine(label, ctx, "close");
				if (refusal) return refusal;
				if (!adapter) return missing("close");
				const answer = guarded(() => adapter.close(label));
				if (answer.ok) owned.release(label);
				return answer;
			},
			/**
			 * The surface's own render. `window.capture` snapshots the app's WKWebView and cannot see
			 * a native sibling, so this is the picture of what was embedded — and its width/height are
			 * what `setBounds` changed.
			 */
			capture: captureCommand({ adapter, mine, missing }),
		},
	});
}
