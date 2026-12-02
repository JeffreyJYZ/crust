/**
 * `crust:stronghold` against a temp root: the locked gate, the file header's crypto parameters, and the
 * bring-up refusals (an empty password, a file that is not a store). The entry round trip and the at-rest
 * proof live in `stronghold-entries.test.ts`. Nothing here writes outside the temp directory, and every
 * password is short on purpose.
 */

import { describe, expect, test } from "bun:test";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { KDF_ITERATIONS, SALT_BYTES, STORE_FILE, type StrongholdFile } from "@/plugins/stronghold";
import { caller, scratch, storeAt } from "./stronghold-fixture.ts";

describe("stronghold locked", () => {
	test("every command but open and close answers locked before open", async () => {
		const root = await scratch();
		try {
			const call = caller(storeAt(root));
			for (const [name, args] of [
				["get", { key: "a" }],
				["set", { key: "a", value: "b" }],
				["delete", { key: "a" }],
				["keys", undefined],
			] as const) {
				expect(await call(name, args)).toEqual({
					ok: false,
					code: "locked",
					message: `stronghold.${name} needs open first`,
				});
			}
			expect(await call("close")).toEqual({ ok: true, closed: true });
			// A locked store never touched the disk.
			expect(await stat(join(root, STORE_FILE)).catch(() => undefined)).toBe(undefined);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});

describe("stronghold open", () => {
	test("writes a header with PBKDF2-SHA256, 600000 rounds, a 16-byte salt and mode 0600", async () => {
		const root = await scratch();
		try {
			const call = caller(storeAt(root));
			expect(await call("open", { password: "pw" })).toEqual({
				ok: true,
				opened: true,
			});
			const path = join(root, STORE_FILE);
			const file = JSON.parse(await readFile(path, "utf8")) as StrongholdFile;
			expect(file.version).toBe(1);
			expect(file.kdf.algorithm).toBe("PBKDF2-SHA256");
			expect(file.kdf.iterations).toBe(KDF_ITERATIONS);
			expect(KDF_ITERATIONS).toBe(600_000);
			expect(Buffer.from(file.kdf.salt, "base64")).toHaveLength(SALT_BYTES);
			expect(file.entries).toEqual({});
			expect((await stat(path)).mode & 0o777).toBe(0o600);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("an empty password, an empty key and a non-string value are bad requests", async () => {
		const root = await scratch();
		try {
			const call = caller(storeAt(root));
			expect(await call("open", { password: "" })).toMatchObject({
				code: "bad-request",
			});
			await call("open", { password: "pw" });
			expect(await call("set", { key: "", value: "v" })).toMatchObject({
				code: "bad-request",
			});
			expect(await call("set", { key: "k", value: 7 })).toMatchObject({
				code: "bad-request",
			});
			expect(await call("get", {})).toMatchObject({
				code: "bad-request",
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a file that is not a store is corrupt, not an empty one", async () => {
		const root = await scratch();
		try {
			await writeFile(join(root, STORE_FILE), '{"version":9}\n');
			expect(await caller(storeAt(root))("open", { password: "pw" })).toMatchObject({
				code: "corrupt",
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
