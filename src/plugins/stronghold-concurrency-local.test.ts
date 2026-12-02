/**
 * `stronghold`'s two in-instance overlap findings and the replaced-header refusal. Two concurrent sets in
 * one instance must keep both in its own cache, and a vault replaced out of band must refuse a write rather
 * than seal entries under keys the new vault cannot read. Split from `stronghold-concurrency.test.ts` for
 * the line cap.
 */

import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { STORE_FILE } from "@/plugins/stronghold";
import { opened, scratch } from "./stronghold-fixture.ts";

describe("one instance, overlapping commits", () => {
	test("two concurrent sets in one instance keep both secrets in its own cache", async () => {
		const root = await scratch();
		try {
			const call = await opened(root);
			expect(
				await Promise.all([
					call("set", { key: "alpha", value: "1" }),
					call("set", { key: "beta", value: "2" }),
				]),
			).toEqual([
				{ ok: true, key: "alpha" },
				{ ok: true, key: "beta" },
			]);
			// Both commands answered ok; the identity guard used to drop the second from the cache.
			expect(await call("get", { key: "alpha" })).toMatchObject({
				ok: true,
				value: "1",
			});
			expect(await call("get", { key: "beta" })).toMatchObject({
				ok: true,
				value: "2",
			});
			expect(await call("keys")).toEqual({
				ok: true,
				keys: ["alpha", "beta"],
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("two concurrent deletes in one instance both disappear from its cache", async () => {
		const root = await scratch();
		try {
			const call = await opened(root);
			await call("set", { key: "alpha", value: "1" });
			await call("set", { key: "beta", value: "2" });
			expect(
				await Promise.all([
					call("delete", { key: "alpha" }),
					call("delete", { key: "beta" }),
				]),
			).toEqual([
				{ ok: true, key: "alpha", deleted: true },
				{ ok: true, key: "beta", deleted: true },
			]);
			expect(await call("keys")).toEqual({ ok: true, keys: [] });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});

describe("a replaced header", () => {
	test("a write refuses instead of sealing entries under keys the new vault cannot read", async () => {
		const root = await scratch();
		try {
			const a = await opened(root, "first");
			// The file is replaced out of band; a second app creates a fresh vault under a new password.
			await rm(join(root, STORE_FILE), { force: true });
			await opened(root, "second");
			expect(await a("set", { key: "token", value: "v" })).toMatchObject({
				ok: false,
				code: "corrupt",
			});
			const witness = await opened(root, "second");
			expect(await witness("keys")).toEqual({ ok: true, keys: [] });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
