/** The APIs measured missing in the reference apps, kept separate from the core table. */

import { type Rule, b, c, f, s, w } from "./rule-builders.ts";

/**
 * A URL argument that names the app's own page: a file URL, a path built from the app directory,
 * or a literal HTML file. Such a load is startup page loading, which maps to the cross-platform
 * config window URL; anything else through `loadURL` is a runtime navigation.
 */
const STARTUP_PAGE = String.raw`(?:file:|__dirname|app\.getAppPath|process\.resourcesPath|["'][^"']*\.html?)`;
const STARTUP_LOAD_URL = new RegExp(String.raw`\.loadURL\s*\([^)]*${STARTUP_PAGE}`);
const RUNTIME_LOAD_URL = new RegExp(String.raw`\.loadURL\s*\((?!.*${STARTUP_PAGE})`);

export const EXTRA_RULES: Rule[] = [
	s(
		"Content-Security-Policy.meta",
		/<meta[^>]+http-equiv\s*=\s*["']Content-Security-Policy["']/i,
		"Remove the meta or add 'unsafe-inline' and move policy to security.csp",
	),
	s(
		"process.versions.chrome",
		/\bprocess\.versions\.chrome\b/,
		"chrome is absent in Bun; report it absent, disclose process.versions.bun, read navigator.userAgent",
		"high",
		["preload", "renderer"],
	),
	s(
		"process.versions.electron",
		/\bprocess\.versions\.electron\b/,
		"electron is absent in Bun; report it absent, disclose process.versions.bun, read navigator.userAgent",
		"high",
		["preload", "renderer"],
	),
	s(
		"process.versions.v8",
		/\bprocess\.versions\.v8\b/,
		"v8 is absent in Bun; report it absent, disclose process.versions.bun, read navigator.userAgent",
		"high",
		["preload", "renderer"],
	),
	f("BrowserWindow.loadFile", /\.loadFile\s*\(/, "Startup page", "crust.config.ts windows[].url"),
	c("BrowserWindow.reload", /\.reload\s*\(/, "Reload", "navigation.reload"),
	s(
		"webPreferences.preload",
		/\bpreload\s*:/,
		"Preload needs a shim; crust injects its own client",
	),
	s("Menu.append", /\.append\s*\(\s*new\s+MenuItem/, "Incremental menu mutation needs a shim"),
	c("Menu.popup", /\.popup\s*\(/, "Context menu", "menu.showContext", "medium"),
	w(
		"window-all-closed",
		/\bwindow-all-closed\b/,
		"listener runs before quit and cannot cancel it; crust always quits on last close",
	),
	s("ipcMain.on", /\bipcMain\.on\s*\(/, "Fire-and-forget IPC needs a plugin"),
	s("ipcRenderer.send", /\bipcRenderer\.send\s*\(/, "Fire-and-forget IPC needs a plugin"),
	c("Menu.getApplicationMenu", /\bMenu\.getApplicationMenu\s*\(/, "Menu", "menu.read"),
	c("Menu.setApplicationMenu", /\bMenu\.setApplicationMenu\s*\(/, "Menu", "menu.setAppMenu"),
	c("Menu", /\bnew\s+Menu\s*\(/, "Menu", "menu.setAppMenu"),
	c(
		"globalShortcut.register",
		/\bglobalShortcut\.register\s*\(/,
		"Shortcut",
		"shortcut.register",
	),
	c(
		"globalShortcut.unregisterAll",
		/\bglobalShortcut\.unregisterAll\s*\(/,
		"Shortcut",
		"shortcut.unregisterAll",
	),
	c(
		"globalShortcut.unregister",
		/\bglobalShortcut\.unregister\s*\(/,
		"Shortcut",
		"shortcut.unregister",
	),
	c(
		"screen.getPrimaryDisplay",
		/\bscreen\.getPrimaryDisplay\s*\(/,
		"Primary display",
		"screen.primary",
	),
	s("dialog.showErrorBox", /\bdialog\.showErrorBox\s*\(/, "Error box needs a shim"),
	c(
		"shell.showItemInFolder",
		/\bshell\.showItemInFolder\s*\(/,
		"Reveal file",
		"opener.revealItem",
	),
	c(
		"BrowserWindow.getAllWindows",
		/\bBrowserWindow\.getAllWindows\s*\(/,
		"Window list",
		"window.list",
	),
	c(
		"BrowserWindow.fromWebContents",
		/\bBrowserWindow\.fromWebContents\s*\(/,
		"Window lookup",
		"window.list",
	),
	c("BrowserWindow.fromId", /\bBrowserWindow\.fromId\s*\(/, "Window lookup", "window.list"),
	c(
		"BrowserWindow.getFocusedWindow",
		/\bBrowserWindow\.getFocusedWindow\s*\(/,
		"Window lookup",
		"window.list",
	),
	f("BrowserWindow.loadURL", STARTUP_LOAD_URL, "Startup page", "crust.config.ts windows[].url"),
	c("BrowserWindow.loadURL", RUNTIME_LOAD_URL, "Navigation", "navigation.loadUrl"),
	c("BrowserWindow.maximize", /\.maximize\s*\(/, "Window sizing", "window.maximize"),
	c("BrowserWindow.restore", /\.restore\s*\(/, "Window sizing", "window.unminimize"),
	c("BrowserWindow.focus", /\.focus\s*\(/, "Window focus", "window.focus"),
	c("BrowserWindow.isMinimized", /\.isMinimized\s*\(/, "Window state", "window.isMinimized"),
	b(
		"BrowserWindow.on",
		/\.on\s*\(\s*['"](?:closed|close|focus|blur|minimize|restore|resize|ready-to-show)['"]/,
		"Window event",
		"app.on(...)",
	),
	w("desktopCapturer.getSources", /\bdesktopCapturer\.getSources\s*\(/, "No screen capture"),
	c("window.Notification", /\bwindow\.Notification\b/, "Notification", "notification.notify"),
	f("app.setName", /\bapp\.setName\s*\(/, "App name", "crust.config.ts app.name"),
	f("app.getName", /\bapp\.getName\s*\(/, "App name", "crust.config.ts app.name"),
	f("app.getVersion", /\bapp\.getVersion\s*\(/, "App version", "crust.config.ts app.version"),
	f("app.getAppPath", /\bapp\.getAppPath\s*\(/, "App path", "os.paths"),
	s(
		"app.setAsDefaultProtocolClient",
		/\bapp\.setAsDefaultProtocolClient\s*\(/,
		"Default protocol needs build.urlScheme",
	),
	f(
		"app.requestSingleInstanceLock",
		/\bapp\.requestSingleInstanceLock\s*\(/,
		"Single instance",
		"crust.config.ts singleInstance.id",
	),
	s("app.emit", /\bapp\.emit\s*\(/, "App events have no backend emitter"),
	s("webContents.openDevTools", /\bwebContents\.openDevTools\s*\(/, "DevTools needs a shim"),
	s("webContents.on", /\bwebContents\.on\s*\(/, "WebContents events need a plugin"),
	w("webContents.startDrag", /\bwebContents\.startDrag\s*\(/, "No OS-level drag source"),
	c(
		"autoUpdater.checkForUpdates",
		/\bautoUpdater\.checkForUpdates\s*\(/,
		"Update check",
		"updater.check",
	),
	c(
		"autoUpdater.quitAndInstall",
		/\bautoUpdater\.quitAndInstall\s*\(/,
		"Update install",
		"updater.install",
	),
	c("clipboard.readText", /\bclipboard\.readText\s*\(/, "Clipboard read", "clipboard.read"),
	c("clipboard.writeText", /\bclipboard\.writeText\s*\(/, "Clipboard write", "clipboard.write"),
	c(
		"clipboard.readImage",
		/\bclipboard\.readImage\s*\(/,
		"Clipboard read",
		"clipboard.readImage",
	),
	c(
		"clipboard.writeImage",
		/\bclipboard\.writeImage\s*\(/,
		"Clipboard write",
		"clipboard.writeImage",
	),
];
