/**
 * macOS platform barrel: the shim singleton plus every darwin adapter a runtime mounts.
 * The symbol table moved to `shim-instance.ts`, which this re-exports, so importing `shim` from
 * here still works while the window path can import it without the whole surface.
 */
export { shim } from "./shim-instance.ts";
export type { Shim } from "./shim-symbols.ts";
export { darwinDialogAdapter, type DarwinDialogAdapter } from "./dialog.ts";
export { windowLiveness, type WindowLivenessState } from "./liveness.ts";
export { darwinPanelShim, extensionList, type PanelShim } from "./panel-shim.ts";
export {
	busyRefusal,
	NS_MODAL_RESPONSE,
	PANEL_KIND,
	PANEL_MAX_PATHS,
	PANEL_STATUS,
	SHEET_CANCEL_TIMEOUT_MS,
	SHEET_POLL_INTERVAL_MS,
} from "./panel-status.ts";
export { createPlatform } from "./platform-factory.ts";
export { DarwinPlatform } from "./platform.ts";
export { PREFLIGHT, preflightError, type PreflightEntry } from "./preflight.ts";
export { awaitSheetResult, type SheetReadings } from "./sheet.ts";
export { darwinWindowAdapter } from "./window-adapter.ts";
export { webviewConfiguration } from "./webview-configuration.ts";
export { CURSOR_SELECTOR, windowChromeSends, type WindowChromeSends } from "./window-chrome.ts";
export { TITLE_BAR_MASK, windowChromeAdapter } from "./window-chrome-adapter.ts";
export { darwinMenuAdapter } from "./menu-api.ts";
