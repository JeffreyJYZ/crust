/**
 * Binary read/write and `mkdir` for `crust:fs`, split from `fs.ts` so the text half stays under the
 * file cap. Wired into the same `commands` table, so a page sees one `fs` namespace.
 *
 * Bytes cross the bridge through the documented `__crustBytes` escape: a `Uint8Array` result is
 * tagged by the server and revived by the page client, so `readBinary` just returns real bytes.
 * The reverse trip is not automatic, JSON.stringify turns a page's `Uint8Array` argument into an
 * object of numeric keys, so `writeBinary` accepts either real bytes (in-process or the bridge's
 * binary route) or the same `{ __crustBytes: base64 }` tag a page can put in a JSON argument.
 * Both commands reuse the plugin's `scoped` helper, so containment is one rule, never two.
 */

import { mkdir as mkdirPath } from "node:fs/promises";

import { CrustError } from "../bridge/errors";

const BYTES_KEY = "__crustBytes";

export interface ReadBinaryArgs {
	path: string;
}

export interface WriteBinaryArgs {
	path: string;
	/** Real bytes, the bridge's tagged base64 form, or a numeric-key object from JSON.stringify of bytes. */
	bytes:
		| Uint8Array
		| { [BYTES_KEY]: string }
		| Record<string, number>;
}

export interface WriteBinaryResult {
	/** Bytes actually written, as `Bun.write` reports them. */
	bytes: number;
}

export interface MkdirArgs {
	path: string;
}

export interface MkdirResult {
	path: string;
	/** False when the directory (or the whole nested chain) already existed. */
	created: boolean;
}

/** Validate and decode a tagged base64 payload; `Buffer.from` alone silently accepts garbage. */
function fromTagged(value: { [BYTES_KEY]: string }, command: string): Uint8Array | undefined {
	const text = value[BYTES_KEY];
	if (typeof text !== "string" || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
		return undefined;
	}
	return Uint8Array.from(Buffer.from(text, "base64"));
}

/** A key that names one byte slot, with no leading zeros and no sign. */
function isIndexKey(key: string): boolean {
	return /^[0-9]+$/.test(key) && (key === "0" || !key.startsWith("0"));
}

/** Whatever the wire delivered, become real bytes or a named bad-request. */
function toBytes(value: unknown, command: string): Uint8Array {
	if (value instanceof Uint8Array) return value;
	if (
		value !== null &&
		typeof value === "object" &&
		typeof (value as Record<string, unknown>)[BYTES_KEY] === "string"
	) {
		const decoded = fromTagged(value as { [BYTES_KEY]: string }, command);
		if (decoded) return decoded;
		throw new CrustError("bad-request", `fs.${command}: "${BYTES_KEY}" is not valid base64`);
	}
	// JSON.stringify turns a page's Uint8Array into an object of numeric keys, so accept that
	// documented shape too: every key must be a byte index and every value a byte in range.
	if (value !== null && typeof value === "object" && !Array.isArray(value)) {
		const record = value as Record<string, unknown>;
		const keys = Object.keys(record);
		// A tag object whose value is not a string is not a numeric-key object.
		if (!(BYTES_KEY in record) || typeof record[BYTES_KEY] !== "string") {
			if (keys.length === 0) return new Uint8Array(0);
			if (keys.every(isIndexKey)) {
				const indices = keys.map((key) => Number(key));
				const length = Math.max(...indices) + 1;
				// Contiguous, no gaps and no duplicates: a sparse object is not honest bytes.
				if (indices.length === length && new Set(indices).size === indices.length) {
					const out = new Uint8Array(length);
					let ok = true;
					for (const key of keys) {
						const v = record[key];
						if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 255) {
							ok = false;
							break;
						}
						out[Number(key)] = v;
					}
					if (ok) return out;
				}
			}
		}
	}
	throw new CrustError(
		"bad-request",
		`fs.${command}: "bytes" must be bytes, a ${BYTES_KEY} tag, or a numeric-key object`,
	);
}

/** A caller's path and the canonical path the scope approved. Only `approved` may be opened. */
export interface ScopedPath {
	path: string;
	approved: string;
}

/** The three commands, addressed by the plugin that spreads them into its own table. */
export function binaryCommands(scoped: (value: unknown) => Promise<ScopedPath>) {
	return {
		readBinary: async ({ path }: ReadBinaryArgs): Promise<Uint8Array> => {
			const { approved: file } = await scoped(path);
			const handle = Bun.file(file);
			if (!(await handle.exists())) {
				throw new CrustError("not-found", `fs.readBinary: no file at ${file}`);
			}
			return new Uint8Array(await handle.arrayBuffer());
		},

		writeBinary: async ({ path, bytes }: WriteBinaryArgs): Promise<WriteBinaryResult> => {
			const { approved: file } = await scoped(path);
			const data = toBytes(bytes, "writeBinary");
			const written = await Bun.write(file, data);
			return { bytes: written };
		},

		mkdir: async ({ path }: MkdirArgs): Promise<MkdirResult> => {
			const { path: raw, approved } = await scoped(path);
			// Recursive mkdir returns the first path it created, or undefined if the whole chain
			// existed, so the verdict is measured, not guessed from a prior stat.
			const first = await mkdirPath(approved, { recursive: true });
			return { path: raw, created: first !== undefined };
		},
	};
}
