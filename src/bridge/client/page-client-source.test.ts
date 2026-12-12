/**
 * The dev-server half: `pageClientSource()` is what `crust/vite` prepends to `<head>` of a page the
 * bridge did not serve. It must still evaluate to the client object, and the page-world console tap
 * must be installed before that client runs, because the tap can only record what happens after it.
 *
 * No webview and no launch: the emitted source is evaluated in a stubbed global, the same way
 * `a11y-page-fake.ts` evaluates the served and dev snippets, so the shape a real Vite page receives
 * is proven without a browser.
 */

import { describe, expect, test } from "bun:test";

import { PAGE_CONSOLE_SOURCE } from "../page-console.ts";
import { pageClientSource } from "./bootstrap.ts";

interface FakeConsole {
	calls: string[];
	log(...args: unknown[]): void;
	info(...args: unknown[]): void;
	warn(...args: unknown[]): void;
	error(...args: unknown[]): void;
	debug(...args: unknown[]): void;
}

function fakeConsole(): FakeConsole {
	const calls: string[] = [];
	const record =
		(...args: unknown[]) =>
		(): void => {
			calls.push(args.map(String).join(" "));
		};
	return { calls, log: record, info: record, warn: record, error: record, debug: record };
}

function fakeDocument() {
	return {
		readyState: "complete",
		dispatchEvent: () => true,
		addEventListener: () => undefined,
	};
}

/** Evaluate the emitted source as Vite's injected script would, in a stubbed page global. */
function evaluateDevPage() {
	const scope: Record<string, unknown> = {
		document: fakeDocument(),
		__CRUST__: { url: "http://127.0.0.1:1", token: "t" },
	};
	const log = fakeConsole();
	const factory = new Function(
		"window",
		"location",
		"console",
		"document",
		`return ${pageClientSource()};`,
	) as (
		window: Record<string, unknown>,
		location: { href: string; search: string },
		console: FakeConsole,
		document: unknown,
	) => Record<string, unknown>;
	const client = factory(
		scope,
		{ href: "http://localhost:5173/", search: "" },
		log,
		scope.document,
	);
	return { scope, log, client };
}

describe("the dev-server page client", () => {
	test("evaluates to the client object, so `return <source>` still answers an api", () => {
		const { client } = evaluateDevPage();
		expect(client).toBeObject();
		expect(typeof client.invoke).toBe("function");
	});

	test("installs the page-world console tap before the client runs", () => {
		const { scope, log } = evaluateDevPage();
		// The tap is the first thing in the emitted source, and a comma expression evaluates left to
		// right, so the tap is installed before `installCrust` gets the world.
		expect(pageClientSource().startsWith(PAGE_CONSOLE_SOURCE.trim().replace(/;$/, ""))).toBe(
			true,
		);
		const entries = scope.__crustConsole as { level: string; args: string[] }[];
		expect(Array.isArray(entries)).toBe(true);
		log.log("ready");
		expect(entries.map((entry) => [entry.level, entry.args])).toContainEqual([
			"log",
			["ready"],
		]);
	});
});
