/**
 * The Windows target encoder, compiled as C against a stub UTF-16 converter. No advapi32, no
 * registry, no GUI. The two identities that used to share `service\account` must now produce
 * different targets, and an ordinary name must keep the exact old target.
 */

import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const STUB = `
typedef unsigned short kc_wchar;
typedef unsigned int kc_dword;
#define SHIM_KC_UTF8 65001u
#define SHIM_KC_TARGET_MAX 2048
static int (*MultiByteToWideChar)(kc_dword cp, kc_dword flags, const char *src, int srclen,
                                  kc_wchar *dst, int dstlen);
/* The C half counts ASCII units, excluding the NUL it writes after the last one. */
int stub_wide(kc_dword cp, kc_dword flags, const char *src, int srclen, kc_wchar *dst, int dstlen) {
	(void)cp; (void)flags;
	if (!src || srclen < 0 || !dst || dstlen <= 0) return 0;
	int n = srclen < dstlen - 1 ? srclen : dstlen - 1;
	for (int i = 0; i < n; i++) dst[i] = (unsigned char)src[i];
	dst[n] = 0;
	return n;
}
`;

const DRIVER = `
static int wide_eq(const kc_wchar *a, const kc_wchar *b) {
	while (*a && *a == *b) { a++; b++; }
	return *a == *b;
}
static int prefix_len(const kc_wchar *prefix) {
	int n = 0;
	while (prefix[n]) n++;
	return n;
}
int test_wave4(void) {
	kc_wchar first[64], second[64], ordinary[64], prefix[64], account[64];
	MultiByteToWideChar = stub_wide;
	if (kc_target("accounts\\\\work", 13, "token", 5, first, 64) != 0) return -1;
	if (kc_target("accounts", 8, "work\\\\token", 10, second, 64) != 0) return -2;
	if (wide_eq(first, second)) return -3;          /* the two collisions are now distinct */
	if (kc_target("app", 3, "token", 5, ordinary, 64) != 0) return -4;
	kc_wchar legacy[] = {'a','p','p','\\\\','t','o','k','e','n',0};
	if (!wide_eq(ordinary, legacy)) return -5;      /* no-backslash names keep the old target */
	if (kc_prefix("accounts\\\\work", 13, prefix, 64) <= 0) return -6;
	int at = prefix_len(prefix);
	if (kc_escape_wide(first + at, account, 64) < 0) return -7;
	kc_wchar want[] = {'t','o','k','e','n',0};
	if (!wide_eq(account, want)) return -8;
	if (kc_prefix("accounts", 8, prefix, 64) <= 0) return -9;
	at = prefix_len(prefix);
	if (kc_escape_wide(second + at, account, 64) < 0) return -10;
	kc_wchar want2[] = {'w','o','r','k','\\\\','t','o','k','e','n',0};
	if (!wide_eq(account, want2)) return -11;       /* list answers the original account */
	return 100;
}
`;

function compile(body: string, symbol: string): number {
	const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-keychain-target-${hash}.c`);
	if (!existsSync(path)) writeFileSync(path, body);
	const lib = cc({ source: path, symbols: { [symbol]: { args: [], returns: FFIType.i32 } } });
	return Number((lib.symbols as Record<string, () => number>)[symbol]?.() ?? -99999);
}

describe("the Windows credential target encoder", () => {
	test("separates both colliding pairs and keeps ordinary targets byte-identical", () => {
		const part = readFileSync(join(import.meta.dir, "shim", "49_keychain_target.c"), "utf8");
		expect(compile(`${STUB}\n${part}\n${DRIVER}`, "test_wave4")).toBe(100);
	});
});
