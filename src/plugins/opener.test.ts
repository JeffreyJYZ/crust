/**
 * `crust:opener` proofs that need no AppKit: the shape of every answer, the mapping from an OS status to a
 * bridge code, and that nothing throws. The argument refusals and the async adapter live in
 * `opener-args.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { isAbsolute, resolve } from "node:path";
import { isNotImplemented } from "@/plugins/define.ts";
import { createOpenerPlugin, type OpenerAdapter, openerPlugin } from "@/plugins/opener.ts";
import { fake, NOT_FOUND, OPENED, REFUSED } from "./opener-fake.ts";

describe("opener plugin", () => {
	test("not-implemented without an adapter, naming NSWorkspace", async () => {
		const plugin = createOpenerPlugin();
		for (const result of [
			await plugin.commands.openPath({ path: "/tmp" }),
			await plugin.commands.openUrl({ url: "https://crust.dev" }),
			await plugin.commands.revealItem({ path: "/tmp" }),
		]) {
			expect(isNotImplemented(result)).toBe(true);
			if (isNotImplemented(result)) expect(result.requires).toBe("NSWorkspace");
		}
	});

	test("the default registration is the adapter-less one", () => {
		expect(openerPlugin.name).toBe("opener");
		expect(typeof openerPlugin.commands.openPath).toBe("function");
	});

	test("an opened path answers ok:true with the absolute path it was handed", async () => {
		const { adapter, seen } = fake();
		const result = await createOpenerPlugin(adapter).commands.openPath({
			path: "notes.txt",
		});
		expect(result).toEqual({ ok: true, path: resolve("notes.txt") });
		expect(seen).toEqual([resolve("notes.txt")]);
	});

	test("an absolute path is passed through unchanged", async () => {
		const { adapter, seen } = fake();
		await createOpenerPlugin(adapter).commands.openPath({
			path: "/tmp/crust-note.txt",
		});
		expect(seen).toEqual(["/tmp/crust-note.txt"]);
		expect(isAbsolute("/tmp/crust-note.txt")).toBe(true);
	});

	test("a missing path is not-found and keeps the adapter's reason", async () => {
		const reason = "no path at /tmp/gone";
		const { adapter } = fake({ status: NOT_FOUND, reason });
		const result = await createOpenerPlugin(adapter).commands.openPath({
			path: "/tmp/gone",
		});
		expect(result).toEqual({
			ok: false,
			code: "not-found",
			message: reason,
		});
	});

	test("a refused send is handler-error, so a permission wall is never a success", async () => {
		const reason = "NSWorkspace -openURL: answered NO";
		const { adapter } = fake({ status: REFUSED, reason });
		expect(
			await createOpenerPlugin(adapter).commands.openPath({
				path: "/tmp",
			}),
		).toEqual({
			ok: false,
			code: "handler-error",
			message: reason,
		});
	});

	test("an adapter that throws is a typed failure, never a rejected invoke", async () => {
		const adapter: OpenerAdapter = {
			openPath: () => {
				throw new Error("the opener C unit did not compile");
			},
			openUrl: () => {
				throw new Error("boom");
			},
			revealItem: () => {
				throw new Error("boom");
			},
		};
		const result = await createOpenerPlugin(adapter).commands.openPath({
			path: "/tmp",
		});
		expect(result).toEqual({
			ok: false,
			code: "handler-error",
			message: "the opener C unit did not compile",
		});
	});

	test("any scheme reaches the adapter, not only https", async () => {
		const { adapter, seen } = fake();
		const result = await createOpenerPlugin(adapter).commands.openUrl({
			url: "x-apple.systempreferences:com.apple.preference",
		});
		expect(result).toEqual({
			ok: true,
			url: "x-apple.systempreferences:com.apple.preference",
		});
		expect(seen).toEqual(["x-apple.systempreferences:com.apple.preference"]);
	});

	test("a reveal answers revealed:true, which is the only evidence the send ran", async () => {
		const { adapter, seen } = fake({ status: OPENED, reason: "revealed" });
		const result = await createOpenerPlugin(adapter).commands.revealItem({
			path: "/tmp",
		});
		expect(result).toEqual({ ok: true, path: "/tmp", revealed: true });
		expect(seen).toEqual(["/tmp"]);
	});
});
