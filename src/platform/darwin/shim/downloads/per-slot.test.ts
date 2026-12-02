/**
 * K2/C21 — two concurrent downloads must not share one message buffer.
 *
 * `dl_text`/`dl_destination` were one set of statics for all 32 slots, so download B's
 * `decideDestination` overwrote A's suggested filename before the page had answered A, and A's answer
 * landed in the same destination. The fix gives each slot its own buffers and points the accessors at
 * the current slot before the sink call.
 *
 * The real prelude, block, delegate and api are compiled against a stub Objective-C runtime, so the
 * interleaving is measured with no WebKit, no window and nothing downloaded.
 */
import { describe, expect, test } from "bun:test";
import { cc, FFIType } from "bun:ffi";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import api from "./api.c" with { type: "text" };
import block from "./block.c" with { type: "text" };
import delegate from "./delegate.c" with { type: "text" };
import prelude from "./prelude.c" with { type: "text" };

const STUB = `
static char stub_name[64];
static int stub_n;
const char *stub_seen_a;
const char *stub_seen_b;
static char stub_a[128];
static char stub_b[128];
static int stub_which;

void *objc_getClass(const char *name) { (void)name; return (void *)1; }
void *sel_registerName(const char *name) { (void)name; return (void *)1; }
void *objc_msgSend(void *self, void *sel, ...) { (void)self; (void)sel; return (void *)0; }
int class_addMethod(void *cls, void *name, void *imp, const char *types) {
	(void)cls; (void)name; (void)imp; (void)types; return 1;
}
void objc_registerClassPair(void *cls) { (void)cls; }
void objc_disposeClassPair(void *cls) { (void)cls; }
void *objc_allocateClassPair(void *superclass, const char *name, unsigned long extra) {
	(void)superclass; (void)name; (void)extra; return (void *)1;
}
void stub_copy(char *dst, const char *src, unsigned long cap) {
	unsigned long i = 0;
	while (src[i] && i + 1 < cap) { dst[i] = src[i]; i++; }
	dst[i] = 0;
}
int stub_same(const char *a, const char *b) {
	while (*a && *a == *b) { a++; b++; }
	return *a == *b;
}
`;

const PROBE = `
/* One sink that records which slot's text it saw and answers that slot's destination. */
static void probe_sink(long long token, int kind) {
	if (kind != DL_ASK) return;
	if (stub_which == 0) stub_copy(stub_a, dl_text, sizeof stub_a);
	else stub_copy(stub_b, dl_text, sizeof stub_b);
	stub_which++;
	dl_answer(stub_which == 1 ? "/tmp/from-a.zip" : "/tmp/from-b.zip", 16);
}

void probe_begin(void) {
	dl_sink = (void *)probe_sink;
	dl_tokens[0] = 11;
	dl_tokens[1] = 22;
	dl_downloads[0] = (obj_t)0x1a;
	dl_downloads[1] = (obj_t)0x1b;
	stub_which = 0;
}

/* Drive two decides the way WebKit can: A asks, then B asks before A's answer is used. */
int probe_two_slots(void) {
	probe_begin();
	dl_select(0);
	*dl_destination_len = 0;
	dl_copy(dl_text, DL_TEXT, "alpha.zip");
	if (dl_sink) ((void (*)(long long, int))dl_sink)(11, DL_ASK);
	if (!stub_same(stub_a, "alpha.zip")) return -1;
	dl_select(1);
	*dl_destination_len = 0;
	dl_copy(dl_text, DL_TEXT, "beta.zip");
	if (dl_sink) ((void (*)(long long, int))dl_sink)(22, DL_ASK);
	if (!stub_same(stub_b, "beta.zip")) return -2;
	/* Each slot kept its own answer: 16 characters written into two different buffers. */
	if (!stub_same(dl_destinations[0], "/tmp/from-a.zip")) return -3;
	if (!stub_same(dl_destinations[1], "/tmp/from-b.zip")) return -4;
	if (dl_destination_lens[0] != 16 || dl_destination_lens[1] != 16) return -5;
	/* Selecting a slot changes which storage the accessors name. */
	dl_select(0);
	if (dl_destination != dl_destinations[0]) return -6;
	dl_select(1);
	if (dl_destination != dl_destinations[1]) return -7;
	return 100;
}
`;

function probe(): number {
	const source = `${STUB}\n${prelude}\n${block}\n${delegate}\n${api}\n${PROBE}`;
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-download-slots-msg-${hash}.c`);
	writeFileSync(path, source);
	const lib = cc({
		source: path,
		flags: ["-framework", "AppKit", "-framework", "Foundation", "-framework", "WebKit"],
		symbols: { probe_two_slots: { args: [], returns: FFIType.i32 } },
	});
	return Number(
		(lib.symbols as unknown as Record<string, () => number>).probe_two_slots?.() ?? -1,
	);
}

describe.skipIf(process.platform !== "darwin")("two downloads keep their own message", () => {
	test("a second decide does not overwrite the first download's text or answer", () => {
		expect(probe()).toBe(100);
	});
});
