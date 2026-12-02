/**
 * The plugins whose behaviour comes from a native platform half: the pasteboard, the shell
 * opener, the OS facts, key dispatch, the window and its geometry, the menu bar, appearance,
 * the Dock, power sources and the accessibility tree.
 *
 * Re-exports only, so `index.ts` stays a map of the plugin surface rather than the surface itself.
 */

export {
	type AccessibilityAdapter,
	accessibilityPlugin,
	createAccessibilityPlugin,
} from "./accessibility";
export { type ClipboardAdapter, clipboardPlugin, createClipboardPlugin } from "./clipboard";
export { createDockPlugin, type DockAdapter, dockPlugin } from "./dock";
export {
	createFindInPagePlugin,
	type FindAdapter,
	type FindFailure,
	type FindOutcome,
	type FindQuery,
	findinpagePlugin,
} from "./findinpage";
export { createMenuPlugin, type MenuAdapter, menuPlugin } from "./menu";
export {
	createNavigationPlugin,
	type NavigationAdapter,
	type NavigationEventKind,
	type NavigationEventPayload,
	type NavigationFailure,
	type NavigationInstall,
	type NavigationState,
	navigationPlugin,
} from "./navigation";
export {
	createNetworkPlugin,
	NETWORK_LOG_LIMIT,
	NETWORK_SCHEME,
	type NetworkAction,
	type NetworkAdapter,
	type NetworkInstall,
	type NetworkLogEntry,
	type NetworkRule,
	type NetworkStatus,
	networkPlugin,
} from "./network";
export { createOpenerPlugin, type OpenerAdapter, openerPlugin } from "./opener";
export { createOsPlugin, type OsAdapter, osPlugin } from "./os";
export { createPositionerPlugin, positionerPlugin } from "./positioner";
export { createPowerPlugin, POWER_COMMANDS, type PowerAdapter, powerPlugin } from "./power";
export {
	createPreviewPlugin,
	type PreviewCommands,
	type PreviewHideResult,
	type PreviewPluginOptions,
	type PreviewShown,
	type PreviewSurface,
	type ShowArgs as PreviewShowArgs,
} from "./preview";
export {
	type CloseOutcome as PtyCloseOutcome,
	createPtyPlugin,
	type ListOutcome as PtyListOutcome,
	type OpenOutcome as PtyOpenOutcome,
	type PtyCommands,
	type PtyFailure as PtyRefusal,
	type ResizeOutcome as PtyResizeOutcome,
	type WriteOutcome as PtyWriteOutcome,
} from "./pty";
export {
	createScreenPlugin,
	SCREEN_COMMANDS,
	type ScreenAdapter,
	type ScreenBounds,
	type ScreenFailure,
	type ScreenListResult,
	type ScreenPrimaryResult,
	type ScreenRecord,
	screenPlugin,
} from "./screen";
export { createShortcutsPlugin, type ShortcutAdapter, shortcutsPlugin } from "./shortcuts";
export {
	type Appearance,
	type AppearancePreference,
	type AppearanceSource,
	createThemePlugin,
	THEME_CHANGED,
	type ThemeAdapter,
	type ThemePlugin,
	type ThemeState,
	themePlugin,
} from "./theme";
export {
	createWindowPlugin,
	WINDOW_COMMANDS,
	WindowAdapterError,
	type WindowCloseResult,
	type WindowCreateArgs,
	type WindowCreateOptions,
	type WindowCreateResult,
	type WindowErrorCode,
	type WindowFailure,
	type WindowFocusResult,
	type WindowLabelArgs,
	type WindowListResult,
	type WindowNative,
	type WindowOpenResult,
	type WindowSetTitleArgs,
	type WindowTitleResult,
	windowPlugin,
} from "./window";
export { createWindowStatePlugin, windowStatePlugin } from "./window-persist";
