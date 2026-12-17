/**
 * The ConPTY quarantine as source claims: the C must not close a pipe an unjoined reader can still
 * use, and reclaim must never block the adapter's 20 ms tick. These run on macOS; the real join
 * timeout belongs to Windows CI.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PTY_PARTS, readPtyPart } from "./pty-source.ts";

const CONTRACT = readPtyPart("63_pty.c");
const IO = readPtyPart("66_pty_io.c");
const REAP = readPtyPart("67_pty_reap.c");
const FFI = readFileSync(join(import.meta.dir, "pty-ffi.ts"), "utf8");
const CLEANUP = readFileSync(join(import.meta.dir, "pty-cleanup.ts"), "utf8");

describe("quarantine in the C unit", () => {
	test("a slot carries quarantine but no unsynchronised cross-thread flag", () => {
		expect(CONTRACT).toContain("int quarantined;");
		expect(CONTRACT).not.toContain("volatile");
		expect(CONTRACT).not.toContain("reader_done");
		expect(IO).not.toContain("reader_done");
	});

	test("close never closes a handle the unjoined reader still uses", () => {
		const close = IO.slice(IO.indexOf("int shim_pty_close("));
		const quarantined = close.indexOf("slot->quarantined = 1;");
		expect(quarantined).toBeGreaterThan(0);
		const reader = close.indexOf("CloseHandle(slot->reader)");
		const output = close.indexOf("CloseHandle(slot->output)");
		const incomplete = close.indexOf("return 2;", quarantined);
		expect(incomplete).toBeGreaterThan(quarantined);
		expect(incomplete).toBeLessThan(reader);
		expect(reader).toBeGreaterThan(quarantined);
		expect(output).toBeGreaterThan(quarantined);
		// The ordinary path's order is unchanged.
		expect(close.indexOf("TerminateProcess")).toBeLessThan(close.indexOf("ClosePseudoConsole"));
		expect(close.indexOf("ClosePseudoConsole")).toBeLessThan(output);
	});

	test("write, resize and kill refuse a quarantined slot", () => {
		expect(IO).toContain("slot->draining || slot->quarantined || !data");
		expect(IO).toContain("if (!slot || slot->draining || slot->quarantined) return 0;");
		expect(IO).toContain("if (!slot || slot->quarantined) return 0;");
	});

	test("reap polls the reader handle without ever blocking the tick", () => {
		expect(PTY_PARTS).toHaveLength(5);
		expect(REAP).toContain("int shim_pty_reap(int index) {");
		expect(REAP).toContain("WaitForSingleObject(slot->reader, 0)");
		expect(REAP).not.toMatch(/WaitForSingleObject\(slot->reader,\s*[1-9]/);
		const cleared = REAP.indexOf("slot->quarantined = 0;");
		expect(cleared).toBeGreaterThan(0);
		expect(cleared).toBeLessThan(REAP.indexOf("shim_pty_release(slot)"));
	});
});

describe("the FFI edge and the retry contract", () => {
	test("declares reap in the interface and in the compiled symbol table", () => {
		expect(FFI).toContain("shim_pty_reap(index: number): number;");
		expect(FFI).toContain("shim_pty_reap: { args: [I32], returns: I32 }");
	});

	test("the adapter has no give-up count, so a later close can still reap", () => {
		expect(CLEANUP).not.toContain("REAP_ATTEMPTS");
		expect(CLEANUP).not.toContain("exhausted");
		expect(CLEANUP).toContain('if (state !== "incomplete") return 0;');
	});
});
