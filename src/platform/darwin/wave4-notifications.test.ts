/**
 * Wave-4 notification isolation. Two posts mint different blocks and different result entries;
 * a late callback writes only the entry it was handed, and reaping frees only completed entries.
 * The C unit is compiled against a stub Objective-C runtime with fixed objc_msgSend prototypes —
 * no UserNotifications call, no notification posted, no GUI touched.
 */

import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIR = join(import.meta.dir, "notifications");
const PARTS = [
	"00_prelude.c",
	"10_strings.c",
	"20_bundle_id.c",
	"30_blocks.c",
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

const DRIVER = `
int test_wave4(void) {
	nf_entry_t *first = 0;
	nf_entry_t *second = 0;
	void *block1 = nf_auth_block_new(&first);
	void *block2 = nf_auth_block_new(&second);
	if (!block1 || !block2 || block1 == block2 || first == second) return -1;
	nf_park(first);
	nf_park(second);
	/* A block is invoked through its invoke word, with the block as the first argument. */
	((nf_auth_block_t *)block2)->invoke(block2, 1, 0);
	((nf_auth_block_t *)block1)->invoke(block1, 0, (void *)777);
	if (!second->done || !second->granted || second->error_code || second->error_text[0]) return -2;
	if (!first->done || first->granted || first->error_code != 1) return -3;
	if (!nf_same(first->error_domain, "UNErrorDomain")) return -4;
	if (!nf_same(first->error_text, "stale text")) return -5;
	nf_reap();
	if (nf_pending != 0) return -6;
	return 100;
}
`;

function compile(body: string, symbol: string): number {
	const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-wave4-notifications-${hash}.c`);
	if (!existsSync(path)) writeFileSync(path, body);
	const lib = cc({ source: path, symbols: { [symbol]: { args: [], returns: FFIType.i32 } } });
	return Number((lib.symbols as Record<string, () => number>)[symbol]?.() ?? -99999);
}

describe("per-post completion identity", () => {
	test("two posts get different blocks and entries; a late error stays in its own entry", () => {
		const body = `${STUB}\n${PARTS.map(read).join("\n")}\n${DRIVER}`;
		expect(compile(body, "test_wave4")).toBe(100);
	});

	test("the modern path reads its own entry, never the old global flags", () => {
		const modern = read("40_modern.c");
		for (const symbol of [
			"auth->done",
			"auth->granted",
			"job->done",
			"job->failed",
			"auth->error_text",
			"auth->error_code",
		]) {
			expect(modern).toContain(symbol);
		}
		for (const gone of [
			"nf_auth_done",
			"nf_auth_granted",
			"nf_job_done",
			"nf_job_failed",
			"nf_error_",
		]) {
			expect(modern).not.toContain(gone);
		}
		expect(read("60_exports.c")).toContain("nf_reap();");
	});
});
