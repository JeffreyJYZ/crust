/**
 * Who owns a `.loadURL(` receiver. A window constructed in the same file is a cross-platform
 * `window.create` carrying the URL; a window that already existed is a darwin-only navigation;
 * an app startup URL stays the config window URL. When the file cannot say which window it is,
 * the finding is a shim naming both options, never a confident darwin-only claim.
 */

import type { Finding } from "./project.ts";

/** A URL argument that names the app's own page, so the load is startup page loading. */
const STARTUP_PAGE = String.raw`(?:file:|__dirname|app\.getAppPath|process\.resourcesPath|["'][^"']*\.html?)`;
const STARTUP_LOAD_URL = new RegExp(String.raw`\.loadURL\s*\([^)]*${STARTUP_PAGE}`);

/** The handle immediately before `.loadURL(`; a call or index receiver has none. */
const LOAD_URL = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\.loadURL\s*\(/;

const BOTH =
	"window.create with the URL if the window is created in this file, " +
	"navigation.loadUrl (darwin only) if it already exists";

type Ownership = "created" | "existing" | "undecided";

interface Row {
	verdict: Finding["verdict"];
	reason: string;
	confidence: Finding["confidence"];
	crust?: string;
	target?: Finding["target"];
}

function escape(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Names in a parameter list, from function declarations and arrow functions in this file. */
function parameters(text: string): Set<string> {
	const names = new Set<string>();
	for (const match of text.matchAll(/\bfunction\b[^(]*\(([^)]*)\)|\(([^)]*)\)\s*=>/g)) {
		for (const part of (match[1] ?? match[2] ?? "").split(",")) {
			const name = part
				.trim()
				.replace(/^\.\.\./, "")
				.split(/[=:]/)[0]
				?.trim();
			if (name) names.add(name);
		}
	}
	return names;
}

function ownership(handle: string, text: string): Ownership {
	const escaped = escape(handle);
	const constructed = new RegExp(`(?:^|[^\\w$.])${escaped}\\s*=\\s*new\\s+BrowserWindow\\b`, "m");
	if (constructed.test(text)) return "created";
	if (parameters(text).has(handle)) return "existing";
	// A handle declared at module scope and never constructed here is a window from elsewhere.
	if (new RegExp(`^(?:const|let|var)\\s+${escaped}\\b`, "m").test(text)) return "existing";
	return "undecided";
}

function row(file: string, lineNo: number, line: string, entry: Row): Finding {
	return {
		file,
		line: lineNo,
		snippet: line.trim().slice(0, 120),
		electron: "BrowserWindow.loadURL",
		verdict: entry.verdict,
		reason: entry.reason,
		confidence: entry.confidence,
		...(entry.crust ? { crust: entry.crust } : {}),
		...(entry.target ? { target: entry.target } : {}),
	};
}

export function loadUrlFindings(
	file: string,
	lineNo: number,
	line: string,
	text: string,
): Finding[] {
	const handle = LOAD_URL.exec(line)?.[1];
	if (!handle) {
		if (!line.includes(".loadURL")) return [];
		return [
			row(file, lineNo, line, {
				verdict: "shim",
				reason: `Receiver not decided: ${BOTH}`,
				confidence: "low",
			}),
		];
	}
	const owner = ownership(handle, text);
	if (owner === "existing")
		return [
			row(file, lineNo, line, {
				verdict: "map",
				reason: "Navigation",
				crust: "navigation.loadUrl",
				target: "command",
				confidence: "high",
			}),
		];
	if (STARTUP_LOAD_URL.test(line))
		return [
			row(file, lineNo, line, {
				verdict: "map",
				reason: "Startup page",
				crust: "crust.config.ts windows[].url",
				confidence: "high",
			}),
		];
	if (owner === "created")
		return [
			row(file, lineNo, line, {
				verdict: "map",
				reason: "Create the window at this URL",
				crust: "window.create",
				target: "command",
				confidence: "high",
			}),
		];
	return [
		row(file, lineNo, line, {
			verdict: "shim",
			reason: `Receiver not decided: ${BOTH}`,
			confidence: "low",
		}),
	];
}
