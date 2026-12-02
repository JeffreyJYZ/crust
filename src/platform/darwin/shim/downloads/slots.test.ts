/**
 * The C slot bound: exercise the real `dl_free_slot`/`dl_slot` from prelude.c without WebKit, then
 * assert that the start and completion paths call them in the one-bound order. A stub ObjC runtime
 * made `bun:ffi` crash here, so the probe drives the slot helpers directly and the call sites are
 * checked against their source.
 */

import { expect, test } from "bun:test";
import { cc, FFIType } from "bun:ffi";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import api from "./api.c" with { type: "text" };
import delegate from "./delegate.c" with { type: "text" };
import prelude from "./prelude.c" with { type: "text" };

const probe = `
long long dl_test_reserve(void) {
	long slot = dl_free_slot();
	if (slot < 0) return 0;
	dl_tokens[slot] = ++dl_next_token;
	return dl_tokens[slot];
}
void dl_test_activate(long long token, obj_t download) {
	long slot = dl_slot(token);
	if (slot >= 0) dl_downloads[slot] = download;
}
void dl_test_release(long long token) {
	long slot = dl_slot(token);
	if (slot >= 0) { dl_downloads[slot] = 0; dl_tokens[slot] = 0; }
}
int dl_test_live(void) {
	int i, count = 0;
	for (i = 0; i < DL_SLOTS; i++) if (dl_tokens[i] != 0) count++;
	return count;
}
`;

interface Probe {
	symbols: {
		dl_test_reserve: () => number | bigint;
		dl_test_activate: (token: number, download: number) => void;
		dl_test_release: (token: number) => void;
		dl_test_live: () => number;
	};
}

function compiled(): Probe {
	const source = `${prelude}\n${probe}`;
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-download-slots-${hash}.c`);
	if (!existsSync(path)) writeFileSync(path, source);
	return cc({
		source: path,
		symbols: {
			dl_test_reserve: { args: [], returns: FFIType.i64 },
			dl_test_activate: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.void },
			dl_test_release: { args: [FFIType.i64], returns: FFIType.void },
			dl_test_live: { args: [], returns: FFIType.i32 },
		},
	}) as unknown as Probe;
}

test("pending plus active downloads share one 32-slot bound", () => {
	const unit = compiled();
	const tokens: number[] = [];
	for (let i = 0; i < 32; i++) {
		const token = Number(unit.symbols.dl_test_reserve());
		expect(token).toBeGreaterThan(0);
		tokens.push(token);
	}
	expect(Number(unit.symbols.dl_test_reserve())).toBe(0);
	for (let i = 0; i < tokens.length; i++) unit.symbols.dl_test_activate(tokens[i]!, 0x1000 + i);
	expect(unit.symbols.dl_test_live()).toBe(32);
	// Completing every pending start must not free a slot: the 33rd still has nowhere to go.
	expect(Number(unit.symbols.dl_test_reserve())).toBe(0);
	unit.symbols.dl_test_release(tokens[0]!);
	expect(unit.symbols.dl_test_live()).toBe(31);
	expect(Number(unit.symbols.dl_test_reserve())).toBeGreaterThan(0);
});

test("the start and completion paths use the reserved slot, not a second counter", () => {
	expect(prelude).toContain("if (!dl_downloads[i] && dl_tokens[i] == 0) return i;");
	expect(api).toMatch(/slot = dl_free_slot\(\);[\s\S]*if \(slot < 0\) return 0;/);
	expect(api).toContain("dl_tokens[slot] = token;");
	expect(api).not.toContain("dl_started_count");
	expect(delegate).toContain("slot = dl_slot(token);");
	expect(delegate).not.toContain("dl_free_slot()");
});

test("a refused start gives its reservation back on every early return", () => {
	// The reservation is marked before the string, URL, request and block steps; each of those can
	// refuse, and a reservation left behind shrinks the 32-slot table per failed start.
	expect(api).toContain("dl_tokens[slot] = DL_RESERVED;");
	const body = api.slice(
		api.indexOf("long long dl_start("),
		api.indexOf("\n}", api.indexOf("long long dl_start(")),
	);
	// Six `return 0` arms: the two before the reservation (no webview/delegate, table full) and the
	// four after it (string, URL, request, block). Those four each clear the reservation.
	expect(body.split("return 0;").length - 1).toBe(6);
	expect(body.split("dl_tokens[slot] = 0;").length - 1).toBe(4);
	expect(body).toContain("dl_tokens[slot] = DL_RESERVED;");
});

test("a cancel or forget returns the start block it no longer needs", () => {
	// WebKit may drop the completion for an abandoned start, so the table entry is returned by the
	// cancel path rather than waiting for a callback that never comes.
	const cancel = api.slice(
		api.indexOf("int dl_cancel("),
		api.indexOf("\n}", api.indexOf("int dl_cancel(")),
	);
	expect(cancel).toContain("dl_start_block_done(token);");
	const forget = api.slice(
		api.indexOf("void dl_forget("),
		api.indexOf("\n}", api.indexOf("void dl_forget(")),
	);
	expect(forget).toContain("dl_start_block_done(token);");
});
