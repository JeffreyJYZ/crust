/**
 * The finding this file pins: `stronghold`'s write queue used to be per plugin instance, so two
 * instances over one vault each captured the same `entries` snapshot at `open` and the later atomic
 * rename dropped the earlier key — while both commands answered `ok`. The queue is now the
 * module-scoped file lock `store` already uses, and every mutation re-reads the file inside it.
 * The one-instance overlap and the replaced header live in `stronghold-concurrency-local.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { STORE_FILE, type StrongholdFile } from "@/plugins/stronghold";
import { caller, opened, scratch, storeAt } from "./stronghold-fixture.ts";

describe("two instances over one vault", () => {
	test("concurrent set keeps both secrets instead of letting the later rename drop one", async () => {
		const root = await scratch();
		try {
			const a = caller(storeAt(root));
			const b = caller(storeAt(root));
			expect(await a("open", { password: "pw" })).toEqual({
				ok: true,
				opened: true,
			});
			expect(await b("open", { password: "pw" })).toEqual({
				ok: true,
				opened: true,
			});

			expect(
				await Promise.all([
					a("set", { key: "alpha", value: "1" }),
					b("set", { key: "beta", value: "2" }),
				]),
			).toEqual([
				{ ok: true, key: "alpha" },
				{ ok: true, key: "beta" },
			]);

			const witness = await opened(root);
			expect(await witness("get", { key: "alpha" })).toMatchObject({
				ok: true,
				value: "1",
			});
			expect(await witness("get", { key: "beta" })).toMatchObject({
				ok: true,
				value: "2",
			});
			expect(await witness("keys")).toEqual({
				ok: true,
				keys: ["alpha", "beta"],
			});
			const file = JSON.parse(
				await readFile(join(root, STORE_FILE), "utf8"),
			) as StrongholdFile;
			expect(Object.keys(file.entries)).toHaveLength(2);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("concurrent deletes of different keys both land", async () => {
		const root = await scratch();
		try {
			const seed = await opened(root);
			expect(await seed("set", { key: "alpha", value: "1" })).toMatchObject({ ok: true });
			expect(await seed("set", { key: "beta", value: "2" })).toMatchObject({ ok: true });
			const a = await opened(root);
			const b = await opened(root);

			expect(
				await Promise.all([a("delete", { key: "alpha" }), b("delete", { key: "beta" })]),
			).toEqual([
				{ ok: true, key: "alpha", deleted: true },
				{ ok: true, key: "beta", deleted: true },
			]);

			const witness = await opened(root);
			expect(await witness("keys")).toEqual({ ok: true, keys: [] });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a concurrent open cannot replace a commit that lands beside it", async () => {
		const root = await scratch();
		try {
			const a = await opened(root);
			const b = caller(storeAt(root));
			await Promise.all([
				a("set", { key: "kept", value: "v" }),
				b("open", { password: "pw" }),
			]);

			const witness = await opened(root);
			expect(await witness("get", { key: "kept" })).toMatchObject({
				ok: true,
				value: "v",
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
