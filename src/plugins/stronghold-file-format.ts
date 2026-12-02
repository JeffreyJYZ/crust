/**
 * The on-disk shape of a `stronghold` vault: constants, the sealed-field validator and the KDF
 * bounds. Split out of `stronghold-file.ts` at the 200-line cap; that file owns reading and writing
 * the document, this one decides whether a document is one this build may open at all.
 */

import { homedir } from "node:os";
import { join } from "node:path";

import type { Sealed, StrongholdEntry, StrongholdFile } from "./stronghold-types.ts";

export const KDF_NAME = "PBKDF2-SHA256";
export const KDF_ITERATIONS = 600_000;
/**
 * The fewest rounds this build will derive from. A store file is the user's own, so its header can
 * claim any count; a header below the KDF's documented parameter is refused rather than obeyed,
 * because one round is no work at all.
 */
export const KDF_MIN_ITERATIONS = KDF_ITERATIONS;
/**
 * The most rounds this build will derive from, and the other half of the same argument: `open` runs
 * on a page-triggered call, so an unbounded header is a denial of service the page can aim at its
 * own app. 5 000 000 is ~8x today's 600 000 — headroom for the hardware-driven bump a future build
 * would write (OWASP's PBKDF2-SHA256 guidance has already moved 600 000 to 1 200 000) — while the
 * worst case stays a few seconds of CPU instead of hours.
 */
export const KDF_MAX_ITERATIONS = 5_000_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const KEY_BITS = 256;
export const STORE_FILE = "stronghold.json";
export const STORE_VERSION = 1;
/**
 * Present when every entry's name and value was resealed with its id as GCM additional data.
 * Absent means a v1 vault written before binding; `open` migrates it in place under the file lock.
 * Keeping the file version at 1 lets an old vault keep opening with older crust builds as well.
 */
export const ENTRY_BINDING = "entry-aad-v1";

/** macOS's per-app data directory; `CRUST_DATA_DIR` wins, because a packaged app already knows its own root. */
export function defaultStoreRoot(app: string): string {
	const override = process.env.CRUST_DATA_DIR;
	if (override !== undefined && override.length > 0) return override;
	return join(homedir(), "Library", "Application Support", app);
}

export function toBase64(bytes: Uint8Array): string {
	return Buffer.from(bytes).toString("base64");
}

/** A plain `ArrayBuffer`-backed copy, so WebCrypto accepts it without a cast. */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
	const buffer = Buffer.from(text, "base64");
	const bytes = new Uint8Array(buffer.length);
	bytes.set(buffer);
	return bytes;
}

function isSealed(value: unknown): value is Sealed {
	if (typeof value !== "object" || value === null) return false;
	const { iv, data } = value as Record<string, unknown>;
	return typeof iv === "string" && typeof data === "string" && iv.length > 0 && data.length > 0;
}

function isEntry(value: unknown): value is StrongholdEntry {
	if (typeof value !== "object" || value === null) return false;
	const { name, value: sealed } = value as Record<string, unknown>;
	return isSealed(name) && isSealed(sealed);
}

/** A file this version can read; anything else is refused before a key is ever derived from it. */
export function isStrongholdFile(value: unknown): value is StrongholdFile {
	if (typeof value !== "object" || value === null) return false;
	const { version, kdf, check, entries } = value as Record<string, unknown>;
	if (version !== STORE_VERSION || !isSealed(check)) return false;
	if (typeof kdf !== "object" || kdf === null) return false;
	const { algorithm, iterations, salt } = kdf as Record<string, unknown>;
	if (algorithm !== KDF_NAME) return false;
	if (
		typeof iterations !== "number" ||
		!Number.isInteger(iterations) ||
		iterations < KDF_MIN_ITERATIONS ||
		iterations > KDF_MAX_ITERATIONS
	) {
		return false;
	}
	if (typeof salt !== "string" || fromBase64(salt).length !== SALT_BYTES) return false;
	const binding = (value as { binding?: unknown }).binding;
	if (binding !== undefined && binding !== ENTRY_BINDING) return false;
	if (typeof entries !== "object" || entries === null) return false;
	return Object.values(entries).every(isEntry);
}

/**
 * The sentence naming the bound a round count breaks, or `undefined` when it is inside both. Only
 * used to name the refusal: an out-of-band header is `corrupt` either way, and the reader says which
 * number it objected to instead of "not a store". Both halves answer it, so they cannot drift.
 */
export function kdfRefusal(iterations: number): string | undefined {
	if (iterations < KDF_MIN_ITERATIONS) {
		return `is below the KDF floor of ${KDF_MIN_ITERATIONS}`;
	}
	if (iterations > KDF_MAX_ITERATIONS) {
		return `is above the KDF ceiling of ${KDF_MAX_ITERATIONS}`;
	}
	return undefined;
}

/** The rounds a parsed object claims, when it claims a count this build will not derive from. */
export function refusedIterations(value: unknown): number | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { kdf } = value as { kdf?: unknown };
	if (typeof kdf !== "object" || kdf === null) return undefined;
	const { iterations } = kdf as { iterations?: unknown };
	if (typeof iterations !== "number" || !Number.isInteger(iterations)) return undefined;
	return kdfRefusal(iterations) === undefined ? undefined : iterations;
}
