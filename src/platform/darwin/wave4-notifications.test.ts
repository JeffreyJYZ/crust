/**
 * Wave-4 notification isolation. Two posts mint different blocks and different result entries;
 * a late callback writes only the entry it was handed, and reaping frees only completed entries.
 * The C unit is compiled against a stub Objective-C runtime with fixed objc_msgSend prototypes  -
 * no UserNotifications call, no notification posted, no GUI touched. A test-only allocator poisons
 * freed memory so a stale callback write is observable without ASan, which TinyCC cannot provide.
 */

import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	COMPLETION_DRIVER,
	TIMEOUT_DRIVER,
} from "./notifications/wave4-notifications-completion.ts";
import { DRIVER, RACE_DRIVER } from "./notifications/wave4-notifications-drivers.ts";

const DIR = join(import.meta.dir, "notifications");
const PARTS = [
	"00_prelude.c",
	"10_strings.c",
	"20_bundle_id.c",
	"30_blocks.c",
	"31_sync.c",
	"32_callbacks.c",
	"35_reap.c",
	"40_modern.c",
	"50_deprecated.c",
	"60_exports.c",
];
const read = (name: string) => readFileSync(join(DIR, name), "utf8");

const STUB = `
#include <string.h>
static const char *sel_names[128];
static int sel_count, release_calls;
void *objc_getClass(const char *name) { (void)name; return (void *)1; }
void *sel_registerName(const char *name) {
	int i;
	for (i = 0; i < sel_count; i++) if (!strcmp(sel_names[i], name)) return (void *)(long)(i + 1);
	sel_names[sel_count] = name;
	return (void *)(long)(++sel_count);
}
void *objc_msgSend(void *self, void *sel, ...) {
	long id = (long)sel;
	const char *name = id > 0 && id <= sel_count ? sel_names[id - 1] : "";
	if (!strcmp(name, "release")) { release_calls++; return 0; }
	if (!strcmp(name, "code")) return (void *)1;
	if (!strcmp(name, "domain")) return (void *)778;
	if (!strcmp(name, "localizedDescription")) return (void *)779;
	if (!strcmp(name, "UTF8String")) {
		if (self == (void *)778) return (void *)"UNErrorDomain";
		if (self == (void *)779) return (void *)"stale text";
		return (void *)"value";
	}
	return (void *)1000;
}
void *class_getInstanceMethod(void *cls, void *sel) { (void)cls; (void)sel; return (void *)1; }
int usleep(unsigned int usec) { (void)usec; return 0; }
`;

/* Inserted after the prelude, so its extern free() declaration is not rewritten by the macro.
   Quarantined pages stay mapped, which lets a driver read 0xA5 where a stale write landed. */
const TEST_FREE = `
void nf_test_free(void *p) { memset(p, 0xA5, 48); }
#define free(p) nf_test_free((p))
extern int pthread_create(void **th, void *attr, void *(*fn)(void *), void *arg);
extern int pthread_join(void *th, void **result);
`;

function compile(driver: string, symbol: string): number {
	const [prelude, ...rest] = PARTS.map(read);
	const body = `${STUB}\n${prelude}\n${TEST_FREE}\n${rest.join("\n")}\n${driver}`;
	const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-wave4-notifications-${hash}.c`);
	if (!existsSync(path)) writeFileSync(path, body);
	const lib = cc({ source: path, symbols: { [symbol]: { args: [], returns: FFIType.i32 } } });
	return Number((lib.symbols as Record<string, () => number>)[symbol]?.() ?? -99999);
}

describe("per-post completion identity", () => {
	test("two posts get different blocks and entries; a late error stays in its own entry", () => {
		expect(compile(DRIVER, "test_wave4")).toBe(100);
	});

	test("an entry whose callback never arrives is retired, and a late invoke cannot read it", () => {
		expect(compile(DRIVER, "test_retire")).toBe(100);
	});

	test("200 abandoned posts park nothing, so the list cannot grow with the post count", () => {
		expect(compile(DRIVER, "test_retire_bounded")).toBe(100);
	});

	test("a callback racing retirement cannot write into the freed entry", () => {
		expect(compile(RACE_DRIVER, "test_retire_race")).toBe(100);
	});

	test("a signalled completion exposes its payload; a timeout leaves done at zero", () => {
		expect(compile(COMPLETION_DRIVER, "test_completion")).toBe(100);
		expect(compile(TIMEOUT_DRIVER, "test_timeout")).toBe(100);
	});

	test("the prelude declares the dispatch and lock primitives", () => {
		const prelude = read("00_prelude.c");
		for (const symbol of [
			"NF_NS_PER_MS",
			"DISPATCH_TIME_NOW",
			"dispatch_semaphore_create",
			"dispatch_semaphore_wait",
			"dispatch_semaphore_signal",
			"dispatch_release",
			"dispatch_time",
			"os_unfair_lock_lock",
			"os_unfair_lock_unlock",
		]) {
			expect(prelude).toContain(symbol);
		}
	});

	test("no part keeps the volatile flag or the old flag-only wait", () => {
		for (const name of PARTS) {
			const source = read(name);
			expect(source).not.toContain("volatile int done");
			expect(source).not.toContain("nf_wait(volatile int *flag");
		}
	});

	test("sync and callbacks hold the lifetime lock and signal completion", () => {
		const sync = read("31_sync.c");
		for (const symbol of [
			"nf_lifetime_lock",
			"nf_sync_init",
			"static int nf_wait(nf_entry_t *entry, int millis)",
			"dispatch_semaphore_wait(entry->sem, deadline) == 0 ? 0 : 1",
		]) {
			expect(sync).toContain(symbol);
		}
		const callbacks = read("32_callbacks.c");
		for (const symbol of ["nf_lifetime_lock()", "nf_lifetime_unlock()"]) {
			expect(callbacks).toContain(symbol);
		}
		expect(callbacks.split("dispatch_semaphore_signal(entry->sem)").length - 1).toBe(2);
		expect(callbacks.split("if (nf_load_hook)").length - 1).toBe(2);
	});

	test("reap holds the lock across both free paths and releases both semaphores", () => {
		const reap = read("35_reap.c");
		expect(reap).toContain("nf_lifetime_lock()");
		expect(reap).toContain("nf_lifetime_unlock()");
		expect(reap.split("dispatch_release(entry->sem)").length - 1).toBe(2);
	});

	test("modern waits on entries and both part arrays list the new parts in order", () => {
		const modern = read("40_modern.c");
		expect(modern).toContain("if (nf_wait(auth,");
		expect(modern).toContain("if (nf_wait(job,");
		for (const gone of ["if (!auth->done)", "if (!job->done)", "nf_wait(&"]) {
			expect(modern).not.toContain(gone);
		}
		for (const symbol of [
			"auth->granted",
			"job->failed",
			"auth->error_text",
			"auth->error_code",
		]) {
			expect(modern).toContain(symbol);
		}
		const ffi = readFileSync(join(import.meta.dir, "notifications-ffi.ts"), "utf8");
		expect(ffi).toContain('import sync from "./notifications/31_sync.c"');
		expect(ffi).toContain('import callbacks from "./notifications/32_callbacks.c"');
		expect(PARTS.slice(3, 6)).toEqual(["30_blocks.c", "31_sync.c", "32_callbacks.c"]);
		expect(read("60_exports.c")).toContain("nf_reap();");
	});
});
