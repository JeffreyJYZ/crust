/** Core Electron mapping rules, then the line classifier. Additional APIs live in rules-extra.ts. */

import type { Context, Finding, Role } from "./project.ts";
import {
	type Rule,
	b,
	c,
	comlinkReason,
	dynamicReason,
	effectReason,
	f,
	s,
	trpcReason,
	w,
} from "./rule-builders.ts";
import { EXTRA_RULES } from "./rules-extra.ts";
import { loadUrlFindings } from "./window-receiver.ts";

const CORE_RULES: Rule[] = [
	b("ipcMain.handle", /\bipcMain\.handle\s*\(/, "Handler entry", "app.command(...)"),
	c("ipcRenderer.invoke", /\bipcRenderer\.invoke\s*\(\s*["']/, "Literal channel", "app.invoke"),
	s("ipcRenderer.invoke.dynamicChannel", /\bipcRenderer\.invoke\s*\(\s*(?!["'])/, dynamicReason),
	f(
		"BrowserWindow",
		/\bnew\s+BrowserWindow\s*\(/,
		"Startup options",
		"crust.config.ts windows[]",
	),
	b("app.on", /\bapp\.on\s*\(\s*(?!['"]window-all-closed['"])/, "Lifecycle event", "app.on(...)"),
	b("app.quit", /\bapp\.quit\s*\(/, "Quit call", "app.quit()"),
	b("app.whenReady", /\bapp\.whenReady\s*\(/, "Ready hook", "app.on('ready')"),
	c("shell.openExternal", /\bshell\.openExternal\s*\(/, "External link", "opener.openUrl"),
	c(
		"clipboard",
		/\bclipboard\.(?!readText|writeText|readImage|writeImage)\w+\s*\(/,
		"Clipboard call",
		"clipboard.read",
	),
	c("dialog.showOpenDialog", /\bdialog\.showOpenDialog\s*\(/, "Open panel", "dialog.openPanel"),
	c("dialog.showSaveDialog", /\bdialog\.showSaveDialog\s*\(/, "Save panel", "dialog.savePanel"),
	c("Notification", /\bnew\s+Notification\s*\(/, "Notification", "notification.notify"),
	c("Tray", /\bnew\s+Tray\s*\(/, "Tray", "tray.setTitle"),
	c("Menu.buildFromTemplate", /\bMenu\.buildFromTemplate\s*\(/, "Menu", "menu.setAppMenu"),
	c(
		"globalShortcut",
		/\bglobalShortcut\.(?!register|unregister)\w+\s*\(/,
		"Shortcut",
		"shortcut.register",
	),
	c("screen", /\bscreen\.(?!getPrimaryDisplay)\w+\s*\(/, "Display info", "screen.list"),
	c("powerMonitor", /\bpowerMonitor\.\w+\s*\(/, "Power event", "power.onSleep"),
	c("safeStorage", /\bsafeStorage\.\w+\s*\(/, "Secret storage", "keychain.set"),
	c("app.getPath", /\bapp\.getPath\s*\(/, "Path lookup", "os.paths"),

	s("webPreferences.session", /\bsession\s*:/, "Per-window session", "medium"),
	s("webPreferences.partition", /\bpartition\s*:/, "Per-window partition", "medium"),
	s("webRequest", /\bwebRequest\.\w+\s*\(/, "Header rewriting needs a shim"),
	s("printToPDF", /\.printToPDF\s*\(/, "PDF needs a shim"),
	s("setZoomFactor", /\.setZoomFactor\s*\(/, "Zoom needs a shim"),
	s(
		"dialog.showMessageBox",
		/\bdialog\.showMessageBox(?:Sync)?\s*\(/,
		"Message box needs a shim",
	),
	s("protocol.register", /\bprotocol\.register\w*\s*\(/, "Protocol needs a shim"),
	s("nativeImage", /\bnativeImage\.\w+\s*\(/, "Image needs a shim", "medium"),
	s("ipcRenderer.sendSync", /\bipcRenderer\.sendSync\s*\(/, "Sync IPC needs a shim"),
	s("MessagePort", /\b(?:MessagePort|MessageChannelMain)\b/, "Ports need a shim", "medium"),
	s("BrowserView", /\b(?:BrowserView|WebContentsView)\b/, "Embedded view needs a shim", "medium"),
	s("executeJavaScript", /\.executeJavaScript\s*\(/, "Injected script needs a shim", "low"),
	s("Effect.Rpc.make", /\bRpc\.make\s*\(/, effectReason),
	s("Effect.RpcServer.layer", /\bRpcServer\.layer\s*\(/, effectReason),
	s("Effect.RpcClient", /\bRpcClient\s*\(/, effectReason),
	s(
		"electron-trpc",
		/\b(?:initTRPC\.create|ipcLink|createIPCLink|createTRPCProxyClient)\s*\(/,
		trpcReason,
	),
	s("comlink", /\bComlink\.\w+\s*\(/, comlinkReason),
	s("webContents.send", /\bwebContents\.send\s*\(/, "Push needs a plugin, not an app command"),
	s("ipcRenderer.on", /\bipcRenderer\.on\s*\(/, "Push needs a plugin, not an app command"),

	w("webPreferences.nodeIntegration", /\bnodeIntegration\s*:/, "Renderer Node access"),
	w("remote", /\bremote\.\w+|@electron\/remote|enableRemoteModule\s*:/, "Electron remote"),
	w("webContents.debugger", /\bwebContents\.debugger\b/, "Debugger access"),
	w("app.commandLine", /\bapp\.commandLine\b/, "Command line switches"),
	w("setCertificateVerifyProof", /\bsetCertificateVerifyProof\s*\(/, "Certificate override"),
	w("session.loadExtension", /\bloadExtension\s*\(/, "Browser extensions"),
	w("chrome-extension://", /chrome-extension:\/\//, "Browser extensions"),
	w("getAllWebContents", /\bgetAllWebContents\s*\(/, "Process control"),
	w("process.kill", /\bprocess\.kill\s*\(/, "Process control"),
	{
		electron: "renderer.require",
		pattern: /\brequire\s*\(/,
		verdict: "rewrite",
		reason: "Renderer require",
		confidence: "low",
		roles: ["renderer"],
	},
];

const RULES = [...CORE_RULES, ...EXTRA_RULES];

export function classifyLine(
	file: string,
	lineNo: number,
	line: string,
	role: Role,
	ctx: Context,
	text = "",
): Finding[] {
	const found: Finding[] = [];
	for (const rule of RULES) {
		if (rule.roles && !rule.roles.includes(role)) continue;
		if (!rule.pattern.test(line)) continue;
		found.push({
			file,
			line: lineNo,
			snippet: line.trim().slice(0, 120),
			electron: rule.electron,
			verdict: rule.verdict,
			reason: typeof rule.reason === "function" ? rule.reason(ctx) : rule.reason,
			...(rule.crust ? { crust: rule.crust } : {}),
			...(rule.target ? { target: rule.target } : {}),
			confidence: rule.confidence,
		});
	}
	found.push(...loadUrlFindings(file, lineNo, line, text));
	return found;
}
