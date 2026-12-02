/**
 * The two module-level registries a `DarwinPlatform` must bind in its constructor: browser surfaces
 * and native navigation both resolve their host window from the platform, without the runtime
 * feature-plugins file handing it to them.
 */
import { bindBrowserWindows } from "./browser-platform.ts";
import { bindNavigationWindows } from "./navigation-credential.ts";
import type { DarwinPlatform } from "./platform.ts";

/** Bind both registries to the one running platform. */
export function bindPlatformWindows(platform: DarwinPlatform): void {
	bindBrowserWindows(platform);
	// Native reload/loadUrl reattach this window's document token after the page-side scrub.
	bindNavigationWindows(platform);
}
