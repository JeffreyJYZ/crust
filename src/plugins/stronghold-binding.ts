/**
 * Entry binding for `stronghold`, split out of `stronghold.ts` at the 200-line cap.
 *
 * Each sealed field authenticates its entry id as AES-GCM additional data, and `name` is decrypted
 * and checked on every read. A ciphertext copied from another entry then fails the GCM tag instead
 * of returning the wrong secret under the requested key. A vault written before binding was added
 * is still readable: `open` re-seals its entries under the new AAD and rewrites the file atomically
 * while it already holds the file lock. The file version stays 1, so older builds still read it.
 */

import { entryAad, entryId, seal, unseal } from "./stronghold-crypto.ts";
import { ENTRY_BINDING, writeStore } from "./stronghold-file.ts";
import {
	failure,
	type OpenedStore,
	type Sealed,
	type StrongholdEntry,
	type StrongholdFailure,
	type StrongholdFile,
} from "./stronghold-types.ts";

/** Seal both fields under the entry id they belong to. */
export async function sealEntry(
	aes: CryptoKey,
	mac: CryptoKey,
	id: string,
	name: string,
	value: string,
): Promise<StrongholdEntry> {
	return {
		name: await seal(aes, name, entryAad(id, "name")),
		value: await seal(aes, value, entryAad(id, "value")),
	};
}

/** A `get` lookup: `undefined` is a missing key, anything else is verified or a typed refusal. */
export async function openEntry(
	store: OpenedStore,
	key: string,
): Promise<{ ok: true; value: string } | StrongholdFailure | undefined> {
	const id = await entryId(store.keys.mac, key);
	const entry = store.file.entries[id];
	if (entry === undefined) return undefined;
	const opened = await readEntry(store.keys.aes, store.keys.mac, id, entry, key);
	return opened.ok ? { ok: true, value: opened.value } : opened;
}

/** `keys`: decrypt and verify every stored name, never a value. */
export async function namesOf(
	store: OpenedStore,
): Promise<{ ok: true; keys: string[] } | StrongholdFailure> {
	const keys: string[] = [];
	for (const [id, entry] of Object.entries(store.file.entries)) {
		const name = await readName(store.keys.aes, store.keys.mac, id, entry.name);
		if (!name.ok) return name;
		keys.push(name.name);
	}
	return { ok: true, keys: keys.sort() };
}

/** Decrypt and verify both fields; `expected` is the key a `get` caller asked for. */
export async function readEntry(
	aes: CryptoKey,
	mac: CryptoKey,
	id: string,
	entry: StrongholdEntry,
	expected?: string,
): Promise<{ ok: true; name: string; value: string } | StrongholdFailure> {
	const name = await unseal(aes, entry.name, entryAad(id, "name"));
	if (name === undefined) {
		return failure("corrupt", "a stored key name does not authenticate for its entry");
	}
	if ((await entryId(mac, name)) !== id) {
		return failure("corrupt", "a stored key name does not match its entry id");
	}
	if (expected !== undefined && name !== expected) {
		return failure("corrupt", `the stored name for ${expected} does not match`);
	}
	const value = await unseal(aes, entry.value, entryAad(id, "value"));
	if (value === undefined) {
		return failure("corrupt", `the value for ${name} does not authenticate for its entry`);
	}
	return { ok: true, name, value };
}

/** Only the name half, for `keys`: no value is decrypted when listing names. */
export async function readName(
	aes: CryptoKey,
	mac: CryptoKey,
	id: string,
	sealedName: Sealed,
): Promise<{ ok: true; name: string } | StrongholdFailure> {
	const name = await unseal(aes, sealedName, entryAad(id, "name"));
	if (name === undefined) {
		return failure("corrupt", "a stored key name does not authenticate for its entry");
	}
	if ((await entryId(mac, name)) !== id) {
		return failure("corrupt", "a stored key name does not match its entry id");
	}
	return { ok: true, name };
}

/**
 * Upgrade an opened v1 vault in place. A legacy field has no AAD and cannot distinguish a copied
 * ciphertext from the original — that historical tampering cannot be detected after the fact — but
 * once this returns every field on disk is bound and later swaps are refused.
 */
export async function bindStore(
	path: string,
	opened: OpenedStore,
): Promise<OpenedStore | StrongholdFailure> {
	if (opened.file.binding === ENTRY_BINDING) return opened;
	const entries: Record<string, StrongholdEntry> = {};
	for (const [id, entry] of Object.entries(opened.file.entries)) {
		const name = await unseal(opened.keys.aes, entry.name);
		const value = await unseal(opened.keys.aes, entry.value);
		if (
			name === undefined ||
			value === undefined ||
			(await entryId(opened.keys.mac, name)) !== id
		) {
			return failure("corrupt", "an entry in the unbound vault does not authenticate");
		}
		entries[id] = await sealEntry(opened.keys.aes, opened.keys.mac, id, name, value);
	}
	const file: StrongholdFile = {
		...opened.file,
		binding: ENTRY_BINDING,
		entries,
	};
	await writeStore(path, file);
	return { file, keys: opened.keys };
}
