/**
 * Finding 21: GCM without additional data let two valid value ciphertexts be swapped between vault
 * entries and still authenticate, returning the wrong secret under the requested key. Every field
 * now authenticates its entry id, the name is checked on read, and a pre-binding vault is migrated
 * on open rather than locked out.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	createStore,
	deriveKeys,
	ENTRY_BINDING,
	entryAad,
	entryId,
	STORE_FILE,
	type StrongholdFile,
	seal,
} from "@/plugins/stronghold";
import { createStrongholdPlugin } from "@/plugins/stronghold.ts";
import { fromBase64 } from "@/plugins/stronghold-file.ts";

type Call = (name: string, args?: unknown) => Promise<any>;

const roots: string[] = [];

async function scratch(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "crust-stronghold-binding-"));
	roots.push(root);
	return root;
}

afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

function caller(root: string): Call {
	const plugin = createStrongholdPlugin({ root });
	const table = plugin.commands as unknown as Record<
		string,
		(args?: unknown) => Promise<unknown>
	>;
	return async (name, args) => {
		const handler = table[name];
		if (handler === undefined) throw new Error(`no command ${name}`);
		return await handler(args);
	};
}

/** A v1 vault as older crust wrote it: sealed name and value, no entry binding. */
async function legacyVault(root: string): Promise<StrongholdFile> {
	const store = await createStore("pw");
	const alpha = await entryId(store.keys.mac, "alpha");
	const beta = await entryId(store.keys.mac, "beta");
	store.file.entries = {
		[alpha]: {
			name: await seal(store.keys.aes, "alpha"),
			value: await seal(store.keys.aes, "one"),
		},
		[beta]: {
			name: await seal(store.keys.aes, "beta"),
			value: await seal(store.keys.aes, "two"),
		},
	};
	// Older builds had no binding field at all; that is the shape open must still accept.
	delete store.file.binding;
	await writeFile(join(root, STORE_FILE), `${JSON.stringify(store.file, null, "\t")}\n`);
	return store.file;
}

const read = async (root: string): Promise<StrongholdFile> =>
	JSON.parse(await readFile(join(root, STORE_FILE), "utf8")) as StrongholdFile;

describe("entry binding", () => {
	test("an old vault still opens, keeps its secrets and is migrated on disk", async () => {
		const root = await scratch();
		await legacyVault(root);
		const call = caller(root);
		expect(await call("open", { password: "pw" })).toEqual({
			ok: true,
			opened: true,
		});
		expect(await call("get", { key: "alpha" })).toMatchObject({
			ok: true,
			value: "one",
		});
		expect((await read(root)).binding).toBe(ENTRY_BINDING);
		await call("close");
		expect(await caller(root)("get", { key: "beta" })).toMatchObject({
			code: "locked",
		});
		const reopened = caller(root);
		expect(await reopened("open", { password: "pw" })).toMatchObject({
			ok: true,
		});
		expect(await reopened("get", { key: "beta" })).toMatchObject({
			ok: true,
			value: "two",
		});
	}, 30_000); // 600k-round PBKDF2 runs twice here (open + reopen) plus the migration; default 5s is too tight under suite load.

	test("swapping two values between entries answers corrupt", async () => {
		const root = await scratch();
		const original = await legacyVault(root);
		const call = caller(root);
		await call("open", { password: "pw" });
		await call("close");
		const keys = await deriveKeys("pw", fromBase64(original.kdf.salt), original.kdf.iterations);
		const alpha = await entryId(keys.mac, "alpha");
		const beta = await entryId(keys.mac, "beta");
		const file = await read(root);
		const value = file.entries[alpha]!.value;
		file.entries[alpha]!.value = file.entries[beta]!.value;
		file.entries[beta]!.value = value;
		await writeFile(join(root, STORE_FILE), JSON.stringify(file));
		const reopened = caller(root);
		expect(await reopened("open", { password: "pw" })).toMatchObject({
			ok: true,
		});
		expect(await reopened("get", { key: "alpha" })).toMatchObject({
			ok: false,
			code: "corrupt",
		});
		expect(await reopened("get", { key: "beta" })).toMatchObject({
			ok: false,
			code: "corrupt",
		});
	}, 30_000); // same PBKDF2 cost as above, plus a reopen.

	test("a name that decrypts but belongs to another id is refused", async () => {
		const root = await scratch();
		const original = await legacyVault(root);
		const call = caller(root);
		await call("open", { password: "pw" });
		await call("close");
		const keys = await deriveKeys("pw", fromBase64(original.kdf.salt), original.kdf.iterations);
		const alpha = await entryId(keys.mac, "alpha");
		const file = await read(root);
		file.entries[alpha]!.name = await seal(keys.aes, "beta", entryAad(alpha, "name"));
		await writeFile(join(root, STORE_FILE), JSON.stringify(file));
		const reopened = caller(root);
		await reopened("open", { password: "pw" });
		expect(await reopened("get", { key: "alpha" })).toMatchObject({
			ok: false,
			code: "corrupt",
		});
		expect(await reopened("keys")).toMatchObject({
			ok: false,
			code: "corrupt",
		});
	}, 30_000); // same PBKDF2 cost as above.
});
