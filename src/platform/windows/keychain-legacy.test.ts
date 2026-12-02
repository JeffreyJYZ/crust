/**
 * A credential written by the pre-change C target builder is written straight into a fake
 * Credential Manager store, then read and deleted through the new shim. No advapi32, no GUI.
 */

import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LEGACY_STUB = `
#include <string.h>
typedef void *kc_h;
typedef unsigned short kc_wchar;
typedef unsigned int kc_dword;
#define SHIM_KC_UTF8 65001u
#define SHIM_KC_TARGET_MAX 2048
typedef struct {
	kc_dword Flags; kc_dword Type; kc_wchar *TargetName; kc_wchar *Comment; kc_wchar *UserName;
	void *CredentialBlob; kc_dword CredentialBlobSize; kc_dword Persist;
	kc_dword AttributeCount; void *Attributes; kc_wchar *TargetAlias; kc_wchar *UserNameAlias;
} shim_credential_stub;
typedef struct { int used; kc_wchar target[64]; char secret[64]; int length; } stored;
static stored g_store[8];
static shim_credential_stub g_returned;
static void *g_array[8];
static kc_dword g_error = 1168;
static int wide_eq(const kc_wchar *a, const kc_wchar *b) {
	while (*a && *a == *b) { a++; b++; }
	return *a == *b && !*b;
}
static int wide_copy_stub(const kc_wchar *src, kc_wchar *dst, int cap) {
	int n = 0;
	while (src[n] && n + 1 < cap) { dst[n] = src[n]; n++; }
	dst[n] = 0;
	return n;
}
static int stub_wide(kc_dword cp, kc_dword flags, const char *src, int srclen, kc_wchar *dst, int dstlen) {
	(void)cp; (void)flags;
	if (!src || srclen < 0 || !dst || dstlen <= 0) return 0;
	int n = srclen < dstlen - 1 ? srclen : dstlen - 1;
	for (int i = 0; i < n; i++) dst[i] = (unsigned char)src[i];
	dst[n] = 0;
	return n;
}
static kc_dword stub_error(void) { return g_error; }
static int stub_write(void *cred, kc_dword flags) {
	(void)flags;
	shim_credential_stub *c = (shim_credential_stub *)cred;
	for (int i = 0; i < 8; i++) {
		if (g_store[i].used) continue;
		wide_copy_stub(c->TargetName, g_store[i].target, 64);
		g_store[i].length = (int)c->CredentialBlobSize;
		for (int b = 0; b < g_store[i].length && b < 64; b++)
			g_store[i].secret[b] = ((char *)c->CredentialBlob)[b];
		g_store[i].used = 1; g_error = 0;
		return 1;
	}
	return 0;
}
static int stub_read(const kc_wchar *target, kc_dword type, kc_dword flags, void **out) {
	(void)type; (void)flags;
	for (int i = 0; i < 8; i++) {
		if (!g_store[i].used || !wide_eq(target, g_store[i].target)) continue;
		memset(&g_returned, 0, sizeof g_returned);
		g_returned.Type = 1; g_returned.TargetName = g_store[i].target;
		g_returned.UserName = g_store[i].target;
		g_returned.CredentialBlob = g_store[i].secret;
		g_returned.CredentialBlobSize = (kc_dword)g_store[i].length;
		*out = &g_returned; g_error = 0;
		return 1;
	}
	g_error = 1168;
	return 0;
}
static int stub_delete(const kc_wchar *target, kc_dword type, kc_dword flags) {
	(void)type; (void)flags;
	for (int i = 0; i < 8; i++) {
		if (g_store[i].used && wide_eq(target, g_store[i].target)) {
			g_store[i].used = 0; g_error = 0; return 1;
		}
	}
	g_error = 1168;
	return 0;
}
static void stub_free(void *buffer) { (void)buffer; }
static int stub_enumerate(const kc_wchar *filter, kc_dword flags, kc_dword *count, void ***array) {
	(void)filter; (void)flags;
	*count = 0;
	for (int i = 0; i < 8; i++) if (g_store[i].used) {
		memset(&g_returned, 0, sizeof g_returned);
		g_returned.Type = 1; g_returned.TargetName = g_store[i].target;
		g_returned.CredentialBlob = g_store[i].secret;
		g_returned.CredentialBlobSize = (kc_dword)g_store[i].length;
		g_array[*count] = &g_returned; (*count)++;
	}
	*array = g_array;
	return 1;
}
static void *resolve(const char *name) {
	if (!strcmp(name, "MultiByteToWideChar")) return (void *)stub_wide;
	if (!strcmp(name, "GetLastError")) return (void *)stub_error;
	if (!strcmp(name, "CredWriteW")) return (void *)stub_write;
	if (!strcmp(name, "CredReadW")) return (void *)stub_read;
	if (!strcmp(name, "CredDeleteW")) return (void *)stub_delete;
	if (!strcmp(name, "CredFree")) return (void *)stub_free;
	if (!strcmp(name, "CredEnumerateW")) return (void *)stub_enumerate;
	return 0;
}
void *LoadLibraryA(const char *name) { (void)name; return (void *)1; }
void *GetProcAddress(void *module, const char *name) { (void)module; return resolve(name); }
`;

const LEGACY_DRIVER = `
int test_wave4(void) {
	shim_credential_stub old;
	kc_wchar target[64];
	char secret[64];
	const char *legacy = "app\\\\token";
	if (!shim_keychain_available()) return -1;
	for (int i = 0; legacy[i]; i++) target[i] = (unsigned char)legacy[i];
	target[strlen(legacy)] = 0;
	memset(&old, 0, sizeof old);
	old.Type = 1;
	old.TargetName = target;
	old.UserName = target;
	old.CredentialBlob = (void *)"old-secret";
	old.CredentialBlobSize = 10;
	old.Persist = 2;
	if (!CredWriteW(&old, 0)) return -2;    /* the target the old C builder wrote */
	if (shim_keychain_get("app", 3, "token", 5, secret, 64) != 10) return -3;
	if (memcmp(secret, "old-secret", 10)) return -4;
	if (shim_keychain_delete("app", 3, "token", 5) != 1) return -5;
	return 100;
}
`;

function compile(body: string, symbol: string): number {
	const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-keychain-legacy-${hash}.c`);
	if (!existsSync(path)) writeFileSync(path, body);
	const lib = cc({ source: path, symbols: { [symbol]: { args: [], returns: FFIType.i32 } } });
	return Number((lib.symbols as Record<string, () => number>)[symbol]?.() ?? -99999);
}

describe("a credential written before the encoding change", () => {
	test("is still read and deleted through the new target builder", () => {
		const parts = ["48_keychain.c", "49_keychain_target.c"]
			.map((name) => readFileSync(join(import.meta.dir, "shim", name), "utf8"))
			.join("\n");
		expect(compile(`${LEGACY_STUB}\n${parts}\n${LEGACY_DRIVER}`, "test_wave4")).toBe(100);
	});
});
