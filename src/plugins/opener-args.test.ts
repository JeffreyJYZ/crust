/**
 * `crust:opener`'s refusals and async adapter: a bad argument is `bad-request` and the adapter is never
 * called, a URL with no scheme is refused before the OS sees it, and a promise-answering adapter is awaited
 * rather than mistaken for an outcome. Split from `opener.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { createOpenerPlugin, type OpenerAdapter } from "@/plugins/opener.ts";
import { fake, NOT_FOUND, OPENED, REFUSED } from "./opener-fake.ts";

describe("opener arguments and async adapters", () => {
	test("a bad argument is bad-request and the adapter is never called", async () => {
		const { adapter, seen } = fake();
		const plugin = createOpenerPlugin(adapter);
		expect(await plugin.commands.openPath({ path: "" })).toEqual({
			ok: false,
			code: "bad-request",
			message: 'opener.openPath: "path" must be a non-empty string',
		});
		expect(await plugin.commands.revealItem({} as { path: string })).toEqual({
			ok: false,
			code: "bad-request",
			message: 'opener.revealItem: "path" must be a non-empty string',
		});
		expect(
			await plugin.commands.openUrl({ url: 7 } as unknown as {
				url: string;
			}),
		).toEqual({
			ok: false,
			code: "bad-request",
			message: 'opener.openUrl: "url" must be a non-empty string',
		});
		expect(seen).toEqual([]);
	});

	test("a URL with no scheme is refused before the OS sees it", async () => {
		const { adapter, seen } = fake();
		const result = await createOpenerPlugin(adapter).commands.openUrl({
			url: "crust.dev",
		});
		expect(result).toEqual({
			ok: false,
			code: "bad-request",
			message: 'opener.openUrl: "crust.dev" has no scheme, so it is not a URL',
		});
		expect(seen).toEqual([]);
	});

	test("an async adapter is awaited, not mistaken for an outcome", async () => {
		const adapter: OpenerAdapter = {
			openPath: async () => ({ status: OPENED, reason: "opened" }),
			openUrl: async () => ({
				status: REFUSED,
				reason: "no handler for that scheme",
			}),
			revealItem: async () => ({
				status: NOT_FOUND,
				reason: "no path at /gone",
			}),
		};
		const plugin = createOpenerPlugin(adapter);
		expect(await plugin.commands.openPath({ path: "/tmp" })).toEqual({
			ok: true,
			path: "/tmp",
		});
		expect(await plugin.commands.openUrl({ url: "ftp://x" })).toEqual({
			ok: false,
			code: "handler-error",
			message: "no handler for that scheme",
		});
		expect(await plugin.commands.revealItem({ path: "/gone" })).toEqual({
			ok: false,
			code: "not-found",
			message: "no path at /gone",
		});
	});
});
