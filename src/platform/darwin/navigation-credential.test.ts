/**
 * A reload/loadUrl must not 401 after the isolated world scrubs `?token=`. The decision is proved as
 * a pure function plus the adapter's native load path; the actual WebKit request and the page's
 * post-scrub URL need a GUI e2e (e2e:window or e2e:dogear), which this lane does not run.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { setBridgeToken } from "@/bridge/window-identity.ts";
import { darwinNavigationAdapter } from "./navigation.ts";
import {
	bindNavigationWindows,
	documentCredential,
	navigationCredentialUrl,
} from "./navigation-credential.ts";
import { fakeNavigation } from "./webview-target-fixture.ts";

const ORIGIN = "http://127.0.0.1:45000";
const BRIDGE = `${ORIGIN}/?window=main&token=doc-token`;

afterEach(() => setBridgeToken(undefined));

describe("native navigation credential", () => {
	test("a bridge document gets a token; a foreign origin gets none", () => {
		setBridgeToken("seed", ORIGIN);
		expect(navigationCredentialUrl(`${ORIGIN}/next`, () => "doc-token")).toBe(
			`${ORIGIN}/next?token=doc-token`,
		);
		expect(navigationCredentialUrl("https://foreign.example/next", () => "doc-token")).toBe(
			"https://foreign.example/next",
		);
		expect(navigationCredentialUrl(`${ORIGIN}/next`, () => undefined)).toBe(`${ORIGIN}/next`);
	});

	test("the credential comes from this window's own document, never another label's", () => {
		bindNavigationWindows({
			windowLabels: () => ["main", "child"],
			windowUrl: (label) =>
				label === "main" ? BRIDGE : `${ORIGIN}/?window=child&token=child`,
		});
		expect(documentCredential("main")).toBe("doc-token");
		expect(documentCredential("child")).toBe("child");
		expect(documentCredential("gone")).toBeUndefined();
	});

	test("loadUrl requests a tokenized bridge URL and a bare foreign URL", () => {
		setBridgeToken("seed", ORIGIN);
		bindNavigationWindows({ windowLabels: () => ["main"], windowUrl: () => BRIDGE });
		const { symbols } = fakeNavigation();
		const loads: string[] = [];
		const native = {
			...symbols,
			crust_nav_load_url: (_web: number, bytes: Uint8Array, len: number) => {
				loads.push(new TextDecoder().decode(bytes.subarray(0, len)));
				return 1;
			},
		};
		const adapter = darwinNavigationAdapter((label) => (label === "main" ? 41 : null), native);
		expect(adapter.loadUrl?.(`${ORIGIN}/next`, "main")).toBe(true);
		expect(adapter.loadUrl?.("https://foreign.example/next", "main")).toBe(true);
		expect(loads).toEqual([`${ORIGIN}/next?token=doc-token`, "https://foreign.example/next"]);
	});
});
