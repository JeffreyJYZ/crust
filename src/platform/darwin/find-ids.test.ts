/**
 * Five superseded searches must not share a completion identity. The C unit is compiled with a
 * probe appended that mints blocks and invokes them directly, so the wrapped-slot misattribution
 * is visible as the id the sink receives — no WebKit search and no window are needed.
 */
import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import blockPart from "./shim/find.c" with { type: "text" };
import idPart from "./shim/find_ids.c" with { type: "text" };
import { auditFlags, auditSource, auditSymbols } from "./shim-audit.ts";

const PROBE = `
static int probe_find_id;
static int probe_find_sink(int id, int found) { (void)found; probe_find_id = id; return 0; }
void crust_probe_find_sink(void) { find_sink = probe_find_sink; }
int crust_probe_find_last(void) { return probe_find_id; }
long crust_probe_find_block(int id) { return (long)find_block_for(id); }
void crust_probe_find_fire(long ptr) {
	find_block_t *block = (find_block_t *)ptr;
	block->invoke(block, 0);
}
void crust_probe_find_release(long ptr) { crust_find_block_release((void *)ptr); }
int crust_probe_find_pending(void) { return crust_find_blocks_pending(); }
int crust_probe_find_drain(void) { return crust_find_blocks_drain(); }
`;

const I32 = FFIType.i32;
const I64 = FFIType.i64;
const V = FFIType.void;

interface Probe {
	symbols: {
		crust_probe_find_sink: () => void;
		crust_probe_find_last: () => number;
		crust_probe_find_block: (id: number) => number;
		crust_probe_find_fire: (ptr: number) => void;
		crust_probe_find_release: (ptr: number) => void;
		crust_probe_find_pending: () => number;
		crust_probe_find_drain: () => number;
	};
}

let unit: Probe | undefined;

function probe(): Probe {
	if (unit) return unit;
	const source = `${auditSource(`${blockPart}\n${idPart}`)}\n${PROBE}`;
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const file = join(tmpdir(), `crust-find-ids-${hash}.c`);
	writeFileSync(file, source);
	unit = cc({
		source: file,
		flags: [
			"-framework",
			"AppKit",
			"-framework",
			"Foundation",
			"-framework",
			"WebKit",
			...auditFlags(),
		],
		symbols: {
			...auditSymbols,
			crust_probe_find_sink: { args: [], returns: V },
			crust_probe_find_last: { args: [], returns: I32 },
			crust_probe_find_block: { args: [I32], returns: I64 },
			crust_probe_find_fire: { args: [I64], returns: V },
			crust_probe_find_release: { args: [I64], returns: V },
			crust_probe_find_pending: { args: [], returns: I32 },
			crust_probe_find_drain: { args: [], returns: I32 },
		},
	}) as unknown as Probe;
	return unit;
}

describe.skipIf(process.platform !== "darwin")("find completion identity", () => {
	test("five in-flight searches own five distinct blocks", () => {
		const { symbols } = probe();
		symbols.crust_probe_find_sink();
		const blocks = [1, 2, 3, 4, 5].map((id) => symbols.crust_probe_find_block(id));
		expect(new Set(blocks).size).toBe(5);
		for (const block of blocks) symbols.crust_probe_find_release(block);
	});

	test("the oldest completion reports its own id, not the fifth search's", () => {
		const { symbols } = probe();
		symbols.crust_probe_find_sink();
		const blocks = [1, 2, 3, 4, 5].map((id) => symbols.crust_probe_find_block(id));
		symbols.crust_probe_find_fire(blocks[0] as number);
		expect(symbols.crust_probe_find_last()).toBe(1);
		for (const block of blocks.slice(1)) symbols.crust_probe_find_release(block);
	});

	test("a completion that never arrives is freed by the owner's teardown drain", () => {
		const { symbols } = probe();
		const blocks = [11, 12, 13].map((id) => symbols.crust_probe_find_block(id));
		expect(symbols.crust_probe_find_pending()).toBeGreaterThanOrEqual(3);
		expect(symbols.crust_probe_find_drain()).toBe(1);
		expect(symbols.crust_probe_find_pending()).toBe(0);
		// Draining twice is harmless, and a fired block is not double-freed by it.
		const later = symbols.crust_probe_find_block(14);
		symbols.crust_probe_find_fire(later);
		expect(symbols.crust_probe_find_drain()).toBe(1);
		expect(symbols.crust_probe_find_last()).toBe(14);
		expect(blocks.length).toBe(3);
	});

	test("the in-flight table is bounded, so an abandoned search is refused rather than leaked", () => {
		const { symbols } = probe();
		const blocks: number[] = [];
		for (let id = 100; id < 200; id++) blocks.push(Number(symbols.crust_probe_find_block(id)));
		// `crust_probe_find_block` answers an i64 pointer, so a refusal reads as 0 once widened.
		expect(blocks.filter((block) => block !== 0).length).toBeLessThanOrEqual(32);
		expect(symbols.crust_probe_find_pending()).toBeLessThanOrEqual(32);
		expect(symbols.crust_probe_find_drain()).toBe(1);
	});

	test("S19: a block invoked twice reports once and never reads a freed entry", () => {
		const { symbols } = probe();
		symbols.crust_probe_find_sink();
		const block = symbols.crust_probe_find_block(301);
		// The first invoke is the answer; the second is WebKit breaking its own contract. Neither may
		// touch freed memory, and the second must not re-report.
		symbols.crust_probe_find_fire(block);
		expect(symbols.crust_probe_find_last()).toBe(301);
		symbols.crust_probe_find_fire(block);
		expect(symbols.crust_probe_find_last()).toBe(301);
		// The entry is back in the pool, so the next search may reuse the same slot.
		const reused = symbols.crust_probe_find_block(302);
		expect(reused).not.toBe(0);
		symbols.crust_probe_find_fire(reused);
		expect(symbols.crust_probe_find_last()).toBe(302);
	});

	test("S19: a fire after the teardown drain is a no-op, not a read of a scavenged slot", () => {
		const { symbols } = probe();
		const block = symbols.crust_probe_find_block(303);
		expect(symbols.crust_probe_find_drain()).toBe(1);
		symbols.crust_probe_find_fire(block);
		// The drain retired the block, so a late callback must not settle anything.
		expect(symbols.crust_probe_find_last()).not.toBe(303);
	});
});
