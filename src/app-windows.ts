/**
 * What a run does with the configured windows: the URL each one loads and the create loop. Split out
 * of `app-loop.ts` when the frame restore pushed it past the line cap; `app-loop.ts` re-exports both,
 * so every caller and test keeps its import.
 */

import type { BridgeTarget } from "@/bridge/server.ts";
import { windowLabelFromSearch, withToken, withWindowLabel } from "@/bridge/window-identity.ts";
import type { CrustConfig, WindowConfig } from "@/config";
import { logEvent } from "@/logging/logger";
import { logLifecycleError } from "./app-log.ts";
import { windowRecord } from "@/logging/records";
import type { Platform } from "./app-types.ts";
import type { FrameMemory } from "./plugins/window-frame-memory.ts";

/**
 * An absolute URL is mandatory: the platform hands it to `NSURL` as-is, and a
 * relative one becomes `about:blank` there. `dev.url` wins verbatim (it is the
 * Vite origin), otherwise the window is served by the bridge.
 *
 * The document carries the window's identity: `?window=<label>` is appended
 * when the configured URL names no window, so the page reads its own label back
 * from `location.search` and the bridge can inject it into the client. A URL
 * that already names its own `window` is left byte-exact.
 *
 * A bridge-served URL also carries `?token=<token>`: the document route refuses a request that
 * cannot present one, so a page fetched without it is a `401`, and a local process fetching `/`
 * never receives the credential. A dev-server page is served by Vite, so it needs no token.
 *
 * The token minted here is a per-document token bound to this window's effective label, minted
 * host-side before the navigation (the same mint `window.create` and the dev handshake already
 * use), so the first GET presents a non-seed token and the document serves in one request. The
 * seed itself never rides on a real bridge's navigation URL. Serving the document on the seed
 * request instead would leave the seed in the page-visible URL: the client bootstrap and the
 * darwin isolated world both read their credential out of `location.search`, so the page would
 * hold the mint-capable process token, bound to `main` whatever `?window=` named. A target with
 * no mint (a test double) falls back to the seed token, and the handler's seed redirect still
 * serves it, as it serves any client that navigates with a seed URL by hand.
 */
export function windowUrl(
	window: WindowConfig,
	devUrl: string | undefined,
	bridge: BridgeTarget | undefined,
): string {
	const path = window.url ?? "/";
	if (devUrl) return withWindowLabel(devUrl, window.label);
	if (!bridge) {
		throw new Error(
			"crust: no page URL, set dev.url, or start through `crust dev` / a built app " +
				"so the bridge can serve the page",
		);
	}
	const url = `${bridge.url.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
	const labelled = withWindowLabel(url, window.label);
	// Bind the minted token to the label the URL itself names: a configured URL carrying its own
	// `?window=` keeps that label (withWindowLabel left it byte-exact), and the handler binds a
	// redirect-minted token to the same value, so the two paths must agree.
	const effectiveLabel = windowLabelFromSearch(new URL(labelled).search) ?? window.label;
	const token =
		bridge.mintPageToken === undefined ? bridge.token : bridge.mintPageToken(effectiveLabel);
	return withToken(labelled, token);
}

/**
 * Create every configured window and say so, so a silent window is visible.
 *
 * A `crust dev` run hands in its frame memory: each label's saved frame is read first and applied
 * once the window exists, through the platform's window-state adapter, so a restarted child reopens
 * where the human left it. The frame is applied here and nowhere later, which is what keeps a
 * page's own `window.setSize` authoritative for the rest of the run. A saved frame the memory
 * refuses, because no display still shows it, never reaches a window, so the configured size is
 * the fallback rather than an off-screen window.
 */
export async function openWindows(
	platform: Platform,
	config: CrustConfig,
	bridge: BridgeTarget | undefined,
	memory?: FrameMemory,
): Promise<void> {
	const saved = memory === undefined ? {} : await memory.restorable();
	for (const window of config.windows) {
		platform.createWindow({
			...window,
			url: windowUrl(window, config.dev?.url, bridge),
		});
		const frame = saved[window.label];
		// The frame the window actually ends with: the restored one when the memory accepted it, the
		// configured size otherwise. One event name (`window.create`) for both this path and the
		// plugin's, so a reader never has to know which internal route made the window.
		let width = window.width;
		let height = window.height;
		if (frame !== undefined && memory !== undefined) {
			try {
				memory.place(window.label, frame);
				width = frame.width;
				height = frame.height;
			} catch {
				// One frame the platform refuses is that window at the configured size, never a
				// failed launch: the window is already up and the human can move it.
			}
		}
		logEvent(
			windowRecord({ event: "create", label: window.label, width, height, visible: true }),
		);
		// A window that exists but never appears is the worst failure: the page runs, the
		// bridge answers, and the screen is empty. Say what was created so a silent window
		// is visible in the log rather than inferred from a user's "nothing happened".
		const restored =
			frame === undefined
				? ""
				: `, restored ${frame.width}x${frame.height} at ${frame.x},${frame.y}`;
		console.log(`  window    ${window.label} created${restored}`);
	}
	memory?.observe();
}

/**
 * The reopen default: bring back the configured windows that are gone. A Dock click on an app with
 * no window records a `reopen` bit; without this it would reach the app and change nothing. An app
 * that registers its own `reopen` listener replaces this default entirely, which is the documented
 * override. A window still open is left alone, so `createWindow` cannot throw duplicate-label here.
 */
/**
 * A label counts as open when any platform read answers for it, not only when
 * `windowLabels()` lists it: on an inactive Space that list can come back empty
 * while the window is still alive, which is the measured reopen defect.
 */
export function isWindowOpen(platform: Platform, label: string): boolean {
	const p = platform as Platform & {
		windowUrl?(label: string): string | undefined;
		nativeWindow?(label: string): number | undefined;
		windowNumber?(label: string): number | undefined;
	};
	if (platform.windowLabels?.().includes(label)) return true;
	if (platform.window?.(label) !== undefined) return true;
	if (p.windowUrl?.(label) !== undefined) return true;
	if (p.nativeWindow?.(label) !== undefined) return true;
	const number = p.windowNumber?.(label);
	if (number !== undefined && number !== 0) return true;
	return false;
}

export async function openMissingWindows(
	platform: Platform,
	config: CrustConfig,
	bridge: BridgeTarget | undefined,
	memory?: FrameMemory,
): Promise<void> {
	const open = new Set(platform.windowLabels?.() ?? []);
	for (const window of config.windows) {
		if (isWindowOpen(platform, window.label)) open.add(window.label);
	}
	const windows = config.windows.filter((window) => !open.has(window.label));
	// A windowless app still owes the Dock a window: otherwise clicking the tile activates a process
	// with nothing on screen, which is the reported defect rather than a deliberate choice. The
	// fallback applies only when no window answers for any label, since an empty `windowLabels()`
	// read is not proof that no window exists.
	const hasAnyWindow = open.size > 0;
	let missing = windows;
	if (missing.length === 0 && !hasAnyWindow) missing = [{ label: "main" } as WindowConfig];
	if (missing.length === 0) return;
	try {
		await openWindows(platform, { ...config, windows: missing }, bridge, memory);
	} catch (cause) {
		const error = cause instanceof Error ? cause : new Error(String(cause));
		// A duplicate label means the window was open all along (the platform's read lied about
		// emptiness); that is a no-op, not a fatal launch. Anything else is real and rethrows.
		if (!/already exists/.test(error.message)) throw cause;
		logLifecycleError(new Error(`reopen: ${error.message}`));
	}
}
