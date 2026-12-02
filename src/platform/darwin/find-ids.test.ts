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
});
