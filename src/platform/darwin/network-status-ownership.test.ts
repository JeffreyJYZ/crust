/**
 * ns_kinds() copies the interface array with SCNetworkInterfaceCopyAll, so it owns that array.
 * Compiled against a counting CF stub, a Linux-free proof that every read drops the copy.
 */

import { cc, FFIType } from "bun:ffi";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { auditSource } from "./shim-audit.ts";

const source = readFileSync(join(import.meta.dir, "shim", "network_status.c"), "utf8");

const STUB = `
#include <string.h>
int ns_kinds(char *dst, int cap);
static int release_calls, null_copy;
void *SCNetworkReachabilityCreateWithName(void *alloc, const char *name) {
	(void)alloc; (void)name; return (void *)902;
}
int SCNetworkReachabilityGetFlags(void *target, unsigned int *flags) {
	(void)target; if (flags) *flags = 0; return 1;
}
int SCNetworkReachabilitySetCallback(void *target, void *callback, void *context) {
	(void)target; (void)callback; (void)context; return 1;
}
int SCNetworkReachabilityScheduleWithRunLoop(void *target, void *runLoop, void *mode) {
	(void)target; (void)runLoop; (void)mode; return 1;
}
void *CFRunLoopGetMain(void) { return (void *)1; }
void *__CFStringMakeConstantString(const char *text) { return (void *)text; }
void *SCNetworkInterfaceCopyAll(void) { return null_copy ? 0 : (void *)900; }
void CFRelease(void *cf) { (void)cf; release_calls++; }
long CFArrayGetCount(void *array) { (void)array; return 1; }
void *CFArrayGetValueAtIndex(void *array, long index) {
	(void)array; (void)index; return (void *)901;
}
void *SCNetworkInterfaceGetInterfaceType(void *iface) {
	(void)iface; return (void *)"IEEE80211";
}
int CFStringGetCString(void *string, char *buffer, long size, unsigned int encoding) {
	(void)string; (void)encoding;
	if (size > 0) { strncpy(buffer, "wifi", (unsigned long)(size - 1)); buffer[size - 1] = 0; }
	return 1;
}
int ns_test_releases(void) {
	char dst[64];
	release_calls = 0; null_copy = 0;
	ns_kinds(dst, 64);
	ns_kinds(dst, 64);
	return release_calls;
}
int ns_test_null(void) {
	char dst[64];
	release_calls = 0; null_copy = 1;
	ns_kinds(dst, 64);
	return release_calls;
}
`;

interface Counters {
	ns_test_releases: () => number;
	ns_test_null: () => number;
}

function compiled(): Counters {
	const body = auditSource(`${STUB}\n${source}`);
	const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
	const file = join(tmpdir(), `crust-network-status-ownership-${hash}.c`);
	if (!existsSync(file)) writeFileSync(file, body);
	const lib = cc({
		source: file,
		symbols: {
			ns_test_releases: { args: [], returns: FFIType.i32 },
			ns_test_null: { args: [], returns: FFIType.i32 },
		},
	});
	return lib.symbols as unknown as Counters;
}

test("every ns_kinds read releases the interface array it copied", () => {
	expect(compiled().ns_test_releases()).toBe(2);
});

test("a NULL interface array is not released", () => {
	expect(compiled().ns_test_null()).toBe(0);
});
