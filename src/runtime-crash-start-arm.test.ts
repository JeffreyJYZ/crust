/**
 * The early-arming proof: `armCrashPart` installs the real signal handlers with no guard child,
 * and a fault taken in that state is still written to the record by the handler itself. The fault
 * runs in a child because it kills whichever process takes it.
 * What this does not prove, and cannot: the record is promoted to `crashes.log` and
 * `last-crash.json` only by the guard, so an armed-but-unspawned process captures its crash and
 * the next launch deletes the capture.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CRASH_EXIT_CODE, crashRecordPath, signalName } from "@/platform/darwin/crash-record";
import { readCrashRecord } from "@/runtime-crash-store";

const roots: string[] = [];

afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/** The fault the child raises: a real null dereference, which the kernel turns into SIGSEGV. */
const BOOM_C = `int boom(void) {\n\tvolatile int *p = (volatile int *)0;\n\treturn *p;\n}\n`;

/**
 * A child that arms through `armCrashPart` alone, with a `start` that would throw if it ran, then
 * faults. Import paths are absolute because the script lives in a temp directory, and `cc` takes
 * the C file's path, not its text.
 */
function childSource(boom: string, record: string, root: string): string {
	const startModule = join(import.meta.dir, "runtime-crash-start.ts");
	const crashModule = join(import.meta.dir, "platform/darwin/crash.ts");
	return [
		`import { cc, FFIType } from "bun:ffi";`,
		`import { armCrashPart } from ${JSON.stringify(startModule)};`,
		`import { armCrashHandlers } from ${JSON.stringify(crashModule)};`,
		`const arming = armCrashPart({`,
		`	root: ${JSON.stringify(root)},`,
		`	record: ${JSON.stringify(record)},`,
		`	start: () => { throw new Error("the guard must not spawn in this proof"); },`,
		`	native: { arm: armCrashHandlers, disarm: () => ({ armed: false, reason: "test" }) },`,
		`	warn: (line: string) => console.error(line),`,
		`});`,
		`if (!arming.armed) process.exit(3);`,
		`const boom = cc({ source: ${JSON.stringify(boom)}, symbols: { boom: { args: [], returns: FFIType.i32 } } });`,
		`boom.symbols.boom();`,
		`process.exit(9);`,
	].join("\n");
}

describe("armCrashPart coverage", () => {
	test("a fault after arming without a guard is still written to the record", async () => {
		const root = await mkdtemp(join(tmpdir(), "crust-crash-arm-"));
		roots.push(root);
		const record = crashRecordPath(root);
		const boom = join(root, "boom.c");
		await writeFile(boom, BOOM_C, "utf8");
		const script = join(root, "child.ts");
		await writeFile(script, childSource(boom, record, root), "utf8");
		const child = Bun.spawn({
			cmd: [process.execPath, script],
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		});
		expect(await child.exited).toBe(CRASH_EXIT_CODE);
		const decoded = readCrashRecord(root);
		expect(decoded).not.toBeNull();
		expect(signalName(decoded?.signal ?? -1)).toBe("SIGSEGV");
		expect(decoded?.handler).toBe("SIGSEGV");
	}, 30_000);
});
