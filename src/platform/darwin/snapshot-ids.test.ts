/**
 * Five superseded captures must not share a completion identity. The C unit is compiled with a
 * probe appended that mints blocks and invokes them directly, so the misattribution is visible as
 * the id the sink receives — no WebKit render and no window are needed.
 */
import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { snapshotSource } from "./snapshot-unit.ts";

const PROBE = `
static int probe_shot_id;
static int probe_shot_sink(int id, int ok) { (void)ok; probe_shot_id = id; return 0; }
void crust_probe_shot_sink(void) { shot_sink = probe_shot_sink; }
int crust_probe_shot_last(void) { return probe_shot_id; }
long crust_probe_shot_block(int id) { return (long)shot_block_for(id); }
void crust_probe_shot_fire(long ptr) {
	shot_block_t *block = (shot_block_t *)ptr;
	block->invoke(block, 0, 0);
}
void crust_probe_shot_release(long ptr) { crust_shot_block_release((void *)ptr); }
int crust_probe_shot_pending(void) { return crust_shot_blocks_pending(); }
int crust_probe_shot_drain(void) { return crust_shot_blocks_drain(); }
`;

const I32 = FFIType.i32;
const I64 = FFIType.i64;
const V = FFIType.void;

interface Probe {
	symbols: {
		crust_probe_shot_sink: () => void;
		crust_probe_shot_last: () => number;
		crust_probe_shot_block: (id: number) => number;
		crust_probe_shot_fire: (ptr: number) => void;
		crust_probe_shot_release: (ptr: number) => void;
		crust_probe_shot_pending: () => number;
		crust_probe_shot_drain: () => number;
	};
}

let unit: Probe | undefined;

function probe(): Probe {
	if (unit) return unit;
	const source = `${snapshotSource}\n${PROBE}`;
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const file = join(tmpdir(), `crust-shot-ids-${hash}.c`);
	writeFileSync(file, source);
	unit = cc({
		source: file,
		flags: ["-framework", "AppKit", "-framework", "Foundation", "-framework", "WebKit"],
		symbols: {
			crust_probe_shot_sink: { args: [], returns: V },
			crust_probe_shot_last: { args: [], returns: I32 },
			crust_probe_shot_block: { args: [I32], returns: I64 },
			crust_probe_shot_fire: { args: [I64], returns: V },
			crust_probe_shot_release: { args: [I64], returns: V },
			crust_probe_shot_pending: { args: [], returns: I32 },
			crust_probe_shot_drain: { args: [], returns: I32 },
		},
	}) as unknown as Probe;
	return unit;
}

describe.skipIf(process.platform !== "darwin")("snapshot completion identity", () => {
	test("five in-flight captures own five distinct blocks", () => {
		const { symbols } = probe();
		symbols.crust_probe_shot_sink();
		const blocks = [1, 2, 3, 4, 5].map((id) => symbols.crust_probe_shot_block(id));
		expect(new Set(blocks).size).toBe(5);
		for (const block of blocks) symbols.crust_probe_shot_release(block);
	});

	test("the oldest completion reports its own id, not the fifth capture's", () => {
		const { symbols } = probe();
		symbols.crust_probe_shot_sink();
		const blocks = [1, 2, 3, 4, 5].map((id) => symbols.crust_probe_shot_block(id));
		symbols.crust_probe_shot_fire(blocks[0] as number);
		expect(symbols.crust_probe_shot_last()).toBe(1);
		for (const block of blocks.slice(1)) symbols.crust_probe_shot_release(block);
	});

	test("each later completion still reports its own id", () => {
		const { symbols } = probe();
		symbols.crust_probe_shot_sink();
		const blocks = [6, 7, 8, 9].map((id) => symbols.crust_probe_shot_block(id));
		for (const [index, block] of blocks.entries()) {
			symbols.crust_probe_shot_fire(block as number);
			expect(symbols.crust_probe_shot_last()).toBe(6 + index);
		}
	});

	test("a capture whose completion never arrives is freed by the teardown drain", () => {
		const { symbols } = probe();
		const blocks = [21, 22, 23].map((id) => symbols.crust_probe_shot_block(id));
		expect(blocks.every((block) => block !== 0)).toBe(true);
		expect(symbols.crust_probe_shot_pending()).toBeGreaterThanOrEqual(3);
		expect(symbols.crust_probe_shot_drain()).toBe(1);
		expect(symbols.crust_probe_shot_pending()).toBe(0);
		// A drained capture is gone from the table, so a later fire of another block still works.
		const later = symbols.crust_probe_shot_block(24);
		expect(later).not.toBe(0);
		symbols.crust_probe_shot_fire(later);
		expect(symbols.crust_probe_shot_last()).toBe(24);
		expect(symbols.crust_probe_shot_drain()).toBe(1);
	});

	test("S19: a capture block invoked twice reports once and cannot read a reused slot", () => {
		const { symbols } = probe();
		symbols.crust_probe_shot_sink();
		const block = symbols.crust_probe_shot_block(401);
		symbols.crust_probe_shot_fire(block);
		expect(symbols.crust_probe_shot_last()).toBe(401);
		// The contract says once; a second call lands on a retired entry and must be dropped.
		symbols.crust_probe_shot_fire(block);
		expect(symbols.crust_probe_shot_last()).toBe(401);
	});

	test("S19: a fire after the drain is a no-op, not a read of a scavenged slot", () => {
		const { symbols } = probe();
		const block = symbols.crust_probe_shot_block(402);
		expect(symbols.crust_probe_shot_drain()).toBe(1);
		symbols.crust_probe_shot_fire(block);
		expect(symbols.crust_probe_shot_last()).not.toBe(402);
	});
});
