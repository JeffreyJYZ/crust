/**
 * The token moved out of the served HTML and onto the navigation URL, which makes "an absolute URL
 * passes through untouched" incomplete: a page that builds `location.origin + "/spare/x"` is naming
 * its own bridge, and the document route answers `401` without the credential. A foreign origin still
 * passes through untouched. A bridge-owned URL gets the command's label and a fresh document token
 * from the bridge's per-call authority — never the process seed, which could mint any label.
 */
import { expect, test } from "bun:test";
import { start, stopAll, testPlugin } from "@/bridge/server/fixtures.ts";
import type { WindowCreateAuthority } from "@/bridge/server/window-create-policy.ts";
import { setBridgeToken } from "@/bridge/window-identity.ts";
import type { PluginContext } from "./define.ts";
import { createWindowPlugin } from "./window.ts";
import { fakeAdapter } from "./window-fake.ts";

const ORIGIN = "http://127.0.0.1:4123";

/** The per-call view the bridge hands `window.create`: an issued document token, not a seed. */
function ctx(token = "tok-1"): PluginContext & { windowCreate: WindowCreateAuthority } {
	return {
		emit: () => {},
		windowCreate: {
			authority: "main",
			refusal: () => undefined,
			mint: () => token,
		},
	};
}

test("a bridge-owned absolute URL gets the issued token, never the process seed", () => {
	setBridgeToken("process-seed", ORIGIN);
	try {
		const adapter = fakeAdapter([]);
		createWindowPlugin(adapter).commands.create(
			{ label: "w", url: `${ORIGIN}/spare/child/x` },
			ctx(),
		);
		expect(adapter.calls).toEqual([
			`create:w:-x-:-:${ORIGIN}/spare/child/x?window=w&token=tok-1`,
		]);
	} finally {
		setBridgeToken(undefined);
	}
});

test("a foreign origin never receives the token", () => {
	setBridgeToken("process-seed", ORIGIN);
	try {
		const adapter = fakeAdapter([]);
		createWindowPlugin(adapter).commands.create(
			{ label: "w", url: "https://example.com/docs" },
			ctx(),
		);
		expect(adapter.calls).toEqual(["create:w:-x-:-:https://example.com/docs"]);
	} finally {
		setBridgeToken(undefined);
	}
});

test("leading whitespace cannot carry the token to a foreign origin", () => {
	const cases = [
		{ url: " https://evil.example/x", want: "https://evil.example/x" },
		{ url: "\thttps://evil.example/x", want: "https://evil.example/x" },
		{ url: " //evil.example/x", want: "//evil.example/x" },
		{ url: "\t//evil.example/x", want: "//evil.example/x" },
		{ url: "\u0000https://evil.example/x", want: "https://evil.example/x" },
		{ url: "\r\n//evil.example/x", want: "//evil.example/x" },
	];
	setBridgeToken("process-seed", ORIGIN);
	try {
		for (const [index, { url, want }] of cases.entries()) {
			const adapter = fakeAdapter([]);
			const label = `w${index}`;
			createWindowPlugin(adapter).commands.create({ label, url }, ctx());
			// WHATWG resolves the untrimmed string to a foreign origin, so the issued token must
			// never be appended. The normalized string is what the adapter receives.
			expect(adapter.calls).toEqual([`create:${label}:-x-:-:${want}`]);
		}
	} finally {
		setBridgeToken(undefined);
	}
});

test("leading whitespace on a bridge URL is normalised before the token is appended", () => {
	setBridgeToken("process-seed", ORIGIN);
	try {
		const adapter = fakeAdapter([]);
		createWindowPlugin(adapter).commands.create(
			{ label: "w", url: ` ${ORIGIN}/spare/child/x` },
			ctx(),
		);
		expect(adapter.calls).toEqual([
			`create:w:-x-:-:${ORIGIN}/spare/child/x?window=w&token=tok-1`,
		]);
	} finally {
		setBridgeToken(undefined);
	}
});

test("a relative URL keeps its label and gains the issued token", () => {
	setBridgeToken("process-seed", ORIGIN);
	try {
		const adapter = fakeAdapter([]);
		createWindowPlugin(adapter).commands.create({ label: "w", url: "/settings?tab=1" }, ctx());
		expect(adapter.calls).toEqual(["create:w:-x-:-:/settings?tab=1&window=w&token=tok-1"]);
	} finally {
		setBridgeToken(undefined);
	}
});

test("a bridge-owned URL cannot carry a page-chosen window label", () => {
	setBridgeToken("process-seed", ORIGIN);
	try {
		const adapter = fakeAdapter([]);
		createWindowPlugin(adapter).commands.create(
			{ label: "child", url: `${ORIGIN}/spare/x?window=admin` },
			ctx(),
		);
		// The command's label replaces the page's, so the document token cannot be bound to a
		// label the page picked.
		expect(adapter.calls).toEqual([
			`create:child:-x-:-:${ORIGIN}/spare/x?window=child&token=tok-1`,
		]);
	} finally {
		setBridgeToken(undefined);
	}
});

test("a page-chosen window label cannot hide behind an encoded key", () => {
	setBridgeToken("process-seed", ORIGIN);
	try {
		const adapter = fakeAdapter([]);
		createWindowPlugin(adapter).commands.create(
			{ label: "child", url: `${ORIGIN}/spare/x?%77indow=admin&tab=1` },
			ctx(),
		);
		expect(adapter.calls).toEqual([
			`create:child:-x-:-:${ORIGIN}/spare/x?tab=1&window=child&token=tok-1`,
		]);
	} finally {
		setBridgeToken(undefined);
	}
});

test("a relative URL cannot carry a page-chosen window label either", () => {
	setBridgeToken("process-seed", ORIGIN);
	try {
		const adapter = fakeAdapter([]);
		createWindowPlugin(adapter).commands.create(
			{ label: "child", url: "/x?window=admin" },
			ctx(),
		);
		expect(adapter.calls).toEqual(["create:child:-x-:-:/x?window=child&token=tok-1"]);
	} finally {
		setBridgeToken(undefined);
	}
});

test("an encoded stale token cannot shadow the issued token on a bridge-owned URL", async () => {
	const adapter = fakeAdapter([]);
	const bridge = start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
	});
	setBridgeToken(bridge.token, bridge.url);
	try {
		const issued = bridge.mintPageToken("child");
		createWindowPlugin(adapter).commands.create(
			{ label: "child", url: `${bridge.url}/child?%74oken=dead` },
			ctx(issued),
		);
		const call = adapter.calls.find((entry) => entry.startsWith("create:child:"));
		if (call === undefined) throw new Error("no window was created");
		const childUrl = call.slice(call.indexOf(":-x-:-:") + ":-x-:-:".length);
		// A stale `%74oken` that survived composition would answer 401 here instead of the app page.
		const served = await fetch(childUrl);
		expect(served.status).toBe(200);
	} finally {
		setBridgeToken(undefined);
		await stopAll();
	}
});

test("with no authority context the URL carries the label but no credential", () => {
	setBridgeToken(undefined);
	const adapter = fakeAdapter([]);
	createWindowPlugin(adapter).commands.create({
		label: "w",
		url: "/settings",
	});
	expect(adapter.calls).toEqual(["create:w:-x-:-:/settings?window=w"]);
});
