/**
 * `crust:stronghold`'s entries: set/get/keys/delete inside one session, and the one proof that matters  - 
 * the file's bytes hold no plaintext and a wrong password is refused instead of opening an empty store.
 * Split from `stronghold.test.ts` for the line cap; the locked gate and header live there.
 */

import { describe, expect, test } from "bun:test";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { STORE_FILE, type StrongholdFile } from "@/plugins/stronghold";
import { caller, scratch, storeAt } from "./stronghold-fixture.ts";

describe("stronghold entries", () => {
	test("set, get, keys and delete round trip inside one session", async () => {
		const root = await scratch();
		try {
			const call = caller(storeAt(root));
			await call("open", { password: "pw" });
			expect(await call("set", { key: "token", value: "abc" })).toEqual({
				ok: true,
				key: "token",
			});
			await call("set", { key: "other", value: "xyz" });
			expect(await call("get", { key: "token" })).toEqual({
				ok: true,
				key: "token",
				value: "abc",
			});
			expect(await call("keys")).toEqual({
				ok: true,
				keys: ["other", "token"],
			});
			expect(await call("get", { key: "missing" })).toMatchObject({
				code: "not-found",
			});
			expect(await call("delete", { key: "token" })).toEqual({
				ok: true,
				key: "token",
				deleted: true,
			});
			expect(await call("delete", { key: "token" })).toEqual({
				ok: true,
				key: "token",
				deleted: false,
			});
			expect(await call("keys")).toEqual({ ok: true, keys: ["other"] });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});

describe("stronghold at rest", () => {
	test("the file holds no plaintext, and only the password opens it again", async () => {
		const root = await scratch();
		try {
			const path = join(root, STORE_FILE);
			const call = caller(storeAt(root));
			await call("open", { password: "pw" });
			await call("set", {
				key: "api-token",
				value: "sk-plaintext-must-not-appear",
			});
			expect(await call("close")).toEqual({ ok: true, closed: true });

			const bytes = await readFile(path, "utf8");
			expect(bytes).not.toContain("sk-plaintext-must-not-appear");
			expect(bytes).not.toContain("api-token");
			expect(bytes).toContain('"iv"');
			const salt = (JSON.parse(bytes) as StrongholdFile).kdf.salt;

			const reopened = caller(storeAt(root));
			expect(await reopened("open", { password: "pw" })).toEqual({
				ok: true,
				opened: true,
			});
			expect(await reopened("get", { key: "api-token" })).toEqual({
				ok: true,
				key: "api-token",
				value: "sk-plaintext-must-not-appear",
			});

			const wrong = caller(storeAt(root));
			expect(await wrong("open", { password: "nope" })).toMatchObject({
				ok: false,
				code: "bad-password",
			});
			// A refused password leaves nothing usable and does not rewrite the store.
			expect(await wrong("keys")).toMatchObject({ code: "locked" });
			expect((JSON.parse(await readFile(path, "utf8")) as StrongholdFile).kdf.salt).toBe(
				salt,
			);
			expect(await caller(storeAt(root))("open", { password: "pw" })).toEqual({
				ok: true,
				opened: true,
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
