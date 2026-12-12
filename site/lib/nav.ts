/** The whole navigation, in the order a reader needs it. One page per entry. */
export interface NavItem {
	label: string;
	href: string;
}

export interface NavGroup {
	label: string;
	items: readonly NavItem[];
}

export const NAV: readonly NavGroup[] = [
	{
		label: "Start",
		items: [
			{ label: "Install", href: "/docs/start/install" },
			{ label: "First app", href: "/docs/start/first-app" },
			{ label: "Project files", href: "/docs/start/files" },
		],
	},
	{
		label: "Guides",
		items: [
			{ label: "Windows", href: "/docs/guides/window" },
			{ label: "Window state", href: "/docs/guides/window-state" },
			{ label: "Activation", href: "/docs/guides/activation" },
			{ label: "Clipboard", href: "/docs/guides/clipboard" },
			{ label: "Shortcuts", href: "/docs/guides/shortcuts" },
			{ label: "Opener and OS", href: "/docs/guides/opener-and-os" },
			{ label: "Shell", href: "/docs/guides/shell" },
			{ label: "Sidecar", href: "/docs/guides/sidecar" },
			{ label: "Single instance", href: "/docs/guides/single-instance" },
			{ label: "Secure storage", href: "/docs/guides/keychain" },
			{ label: "Autostart", href: "/docs/guides/autostart" },
			{ label: "Logging", href: "/docs/guides/logging" },
			{ label: "Performance", href: "/docs/guides/performance" },
			{ label: "Dialogs", href: "/docs/guides/dialogs" },
			{ label: "Tray", href: "/docs/guides/tray" },
			{ label: "Notifications", href: "/docs/guides/notifications" },
			{ label: "Files", href: "/docs/guides/files" },
			{ label: "Database", href: "/docs/guides/database" },
			{ label: "Permissions", href: "/docs/guides/permissions" },
			{ label: "Screen", href: "/docs/guides/screen" },
			{ label: "App lifecycle", href: "/docs/guides/lifecycle" },
			{ label: "Frontend", href: "/docs/guides/frontend" },
			{ label: "Typed IPC", href: "/docs/guides/typed-ipc" },
			{ label: "Dev server", href: "/docs/guides/dev" },
			{ label: "Testing your app", href: "/docs/guides/testing" },
			{ label: "Updater", href: "/docs/guides/updater" },
			{ label: "Packaging", href: "/docs/guides/package" },
			{ label: "Package formats", href: "/docs/guides/package-formats" },
			{ label: "Notarization", href: "/docs/guides/notarize" },
			{ label: "Release", href: "/docs/guides/release" },
			{ label: "Theme", href: "/docs/guides/theme" },
			{ label: "Dock", href: "/docs/guides/dock" },
			{ label: "Power", href: "/docs/guides/power" },
			{ label: "Accessibility", href: "/docs/guides/accessibility" },
			{ label: "Space", href: "/docs/guides/space" },
			{ label: "Navigation", href: "/docs/guides/navigation" },
			{ label: "Find in page", href: "/docs/guides/find-in-page" },
			{ label: "Downloads", href: "/docs/guides/downloads" },
			{ label: "Network", href: "/docs/guides/network" },
			{ label: "Pty", href: "/docs/guides/pty" },
			{ label: "Preview", href: "/docs/guides/preview" },
			{ label: "Browser", href: "/docs/guides/browser" },
			{ label: "Wrap a page", href: "/docs/guides/wrap" },
			{ label: "Wrap a site", href: "/docs/guides/wrap-site" },
			{ label: "Crash reports", href: "/docs/guides/crash-reports" },
			{ label: "Language", href: "/docs/guides/i18n" },
			{ label: "Extensions", href: "/docs/guides/extensions" },
			{ label: "Native extensions", href: "/docs/guides/native-extensions" },
		],
	},
	{
		label: "Reference",
		items: [
			{ label: "Config", href: "/docs/reference/config" },
			{ label: "Config rules", href: "/docs/reference/config-rules" },
			{ label: "Feature plugin config", href: "/docs/reference/config-plugins" },
			{ label: "CLI", href: "/docs/reference/cli" },
			{ label: "Imports", href: "/docs/reference/api" },
			{ label: "Platforms", href: "/docs/reference/platforms" },
			{ label: "Parity", href: "/docs/reference/parity" },
			{ label: "Errors", href: "/docs/reference/errors" },
		],
	},
	{
		label: "Commands",
		items: [
			{ label: "Window", href: "/docs/reference/api-window" },
			{ label: "Testing", href: "/docs/reference/api-testing" },
			{ label: "Files and processes", href: "/docs/reference/api-fs" },
			{ label: "Panels and input", href: "/docs/reference/api-ui" },
			{ label: "Desktop and system", href: "/docs/reference/api-desktop" },
			{ label: "App-level", href: "/docs/reference/api-app" },
			{ label: "Webview", href: "/docs/reference/api-web" },
			{ label: "Updater", href: "/docs/reference/api-updater" },
		],
	},
	{
		label: "Truth",
		items: [
			{ label: "Design", href: "/docs/design" },
			{ label: "Limits", href: "/docs/limits" },
			{ label: "Evidence", href: "/docs/evidence" },
		],
	},
];
