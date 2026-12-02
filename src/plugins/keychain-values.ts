/**
 * The value and refusal half of `crust:keychain`, split from the command surface for the line cap.
 * A name that crosses into a platform half is a C string, so it is validated here, once, rather
 * than in each of the four commands.
 */

import type { KeychainFailure } from "./keychain-types";

/**
 * What a refusal names, per platform. These are the fallbacks when no adapter is passed; the three
 * supported platforms supply one. libsecret's `*_sync` API creates its own main loop, so Linux needs
 * no loop from crust — only libsecret and a Secret Service provider on the session bus.
 */
export const REQUIRES: Record<string, string> = {
	darwin: "SecItemAdd, SecItemCopyMatching and SecItemDelete in Security.framework",
	win32: "CredWriteW, CredReadW and CredDeleteW in advapi32",
	linux: "libsecret-1.so.0 and a Secret Service provider (libsecret-1-0 and gnome-keyring) on the session bus",
};

/**
 * The enumeration API `list` needs, per platform, so its refusal never names the wrong OS. The real
 * darwin and Windows halves bind theirs; only `linux` is still a live refusal, the others are the
 * named fallback for a caller-supplied adapter that omits `list`.
 */
export const REQUIRES_LIST: Record<string, string> = {
	darwin: "SecItemCopyMatching in Security.framework",
	win32: "CredEnumerateW in advapi32",
	linux: "secret_service_search_sync in libsecret",
};

export function reasonOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * A service or account that names one credential: a non-empty string with no NUL. A NUL would
 * truncate the name inside the C string every platform half hands the OS, so two different
 * credentials could collapse onto one entry.
 */
export function nameOf(value: unknown, label: string): string | undefined {
	if (typeof value !== "string" || value.length === 0) return undefined;
	if (value.includes("\0")) return undefined;
	return value;
}

export function badRequest(message: string): KeychainFailure {
	return { ok: false, code: "bad-request", message };
}
