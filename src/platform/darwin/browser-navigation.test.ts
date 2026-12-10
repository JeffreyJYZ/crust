/**
 * The adapter-boundary proof for `browser.origins`: the plugin decides, the platform must cancel.
 * The shared `checkNavigationDecision` opens a surface with a trusted origin and commits a foreign
 * URL the way a redirect would; an adapter that only stored the callback would answer with the
 * foreign URL and fail here. This file also pins that the native delegate actually owns the cancel
 * and that every refused `target=_blank` is still reported to the surface.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkNavigationDecision } from "@/plugins/browser-navigation-contract";
import type { BrowserState } from "@/plugins/browser";
import { darwinBrowserAdapter } from "./browser";
import { reportPopup } from "./browser-popup-channel.ts";
import type { BrowserPorts } from "./browser-ports";
import type { BrowserNative } from "./browser-unit";
import { fakeNavigation } from "./webview-target-fixture.ts";

const state: BrowserState = {
	url: "https://trusted.example/",
	title: "",
	loading: false,
	canGoBack: false,
	canGoForward: false,
};

function native(): BrowserNative {
	return {
		shim_browser_view_new: () => 0x100,
		shim_browser_view_set_frame: () => {},
		shim_browser_view_set_autoresize: () => {},
		shim_browser_view_set_hidden: () => {},
		shim_browser_view_set_insets: () => 1,
		shim_browser_attach: () => 1,
		shim_browser_detach: () => {},
		shim_browser_view_release: () => {},
		shim_browser_ui_install: () => 0,
		shim_browser_ui_installed: () => 1,
		shim_browser_ui_uninstall: () => {},
		shim_browser_set_sink: () => {},
		shim_browser_popups: () => 0,
		shim_browser_popup_url: () => 0,
		shim_browser_capture_decision: () => 2,
	};
}

function ports(): BrowserPorts {
	return {
		native: native(),
		owner: (label) => ({ label: label ?? "main", win: 0x200 }),
		windowOpen: () => true,
		contentView: () => 0x300,
		newWebview: () => 0x400,
		addWebview: () => {},
		removeWebview: () => {},
		releaseView: () => {},
		load: () => 1,
		navNative: () => fakeNavigation().symbols,
		navInstall: () => 0,
		navUninstall: () => {},
		navState: () => state,
		navGoBack: () => 1,
		navGoForward: () => 1,
		opener: () => ({ status: 0, reason: "" }),
		snapshot: async () => ({ width: 1, height: 1, scale: 1, png: "cG5n" }),
	};
}

describe("the darwin surface obeys onNavigate", () => {
	test("a foreign commit is cancelled and the last good page stays", () => {
		expect(checkNavigationDecision(darwinBrowserAdapter(ports())).ok).toBe(true);
	});

	test("a foreign popup is still reported to the surface", () => {
		const opened: string[] = [];
		reportPopup(
			{ onPopup: (url) => opened.push(url) },
			"http://[IP_ADDRESS]/latest/meta-data/",
		);
		expect(opened).toEqual(["http://[IP_ADDRESS]/latest/meta-data/"]);
	});

	test("the popup channel does not gate the report on the navigation decision", () => {
		const source = readFileSync(join(import.meta.dir, "browser-popup-channel.ts"), "utf8");
		expect(source).not.toContain("askDecision");
	});

	test("the native delegate cancels through WebKit's decision handler, not a JS-only guard", () => {
		const read = (file: string) => readFileSync(join(import.meta.dir, "shim", file), "utf8");
		expect(read("navigation.c")).toContain(
			'sel_registerName("webView:decidePolicyForNavigationAction:decisionHandler:")',
		);
		const policy = read("navigation_policy.c");
		expect(policy).toContain("nav_policy_sink(web)");
		expect(policy).toContain("block->invoke(handler, allow ? 1LL : 0LL)");
	});
});
