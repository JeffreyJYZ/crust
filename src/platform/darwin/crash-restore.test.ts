/**
 * The dispositions arm displaces must survive disarm, and a partial arm must leave no crust handler
 * behind. Real signals are never installed: the imported C text is recompiled with `sigaction`
 * redirected to an in-memory table, so the test can read every disposition and fail an exact call.
 * No process is signalled and no app is launched.
 */
import { cc, FFIType, ptr } from "bun:ffi";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crashSource } from "./crash.ts";

const DECLARATION = "extern int sigaction(int, const void *, void *);";
const ACTION_TYPE = `typedef struct {
	cr_handler_t handler;
	unsigned int mask;
	int flags;
} cr_action_t;`;

/** A fake sigaction plus the probes; appended after the type so it can use the same layout. */
const FAKE = `
static cr_action_t fake_actions[32];
static int fake_calls;
static int fake_fail_on;
static long crust_fake_sigaction(int sig, const void *next, void *old) {
	int slot = sig & 31;
	fake_calls++;
	if (fake_calls == fake_fail_on) return -1;
	if (old) *(cr_action_t *)old = fake_actions[slot];
	if (next) fake_actions[slot] = *(const cr_action_t *)next;
	return 0;
}
int crust_test_fail_on(int n) { fake_calls = 0; fake_fail_on = n; return 0; }
int crust_test_handler(int sig) { return (int)(long)fake_actions[sig & 31].handler; }
int crust_test_flags(int sig) { return fake_actions[sig & 31].flags; }
int crust_test_set(int sig, long handler, int flags) {
	fake_actions[sig & 31].handler = (cr_handler_t)handler;
	fake_actions[sig & 31].flags = flags;
	return 0;
}
`;

const SIGNALS = [4, 6, 8, 10, 11];
const P = FFIType.ptr;
const I32 = FFIType.i32;
const I64 = FFIType.i64;

interface Probe {
	symbols: {
		crust_crash_arm: (bytes: number, length: number) => number;
		crust_crash_disarm: () => number;
		crust_crash_armed: () => number;
		crust_test_fail_on: (n: number) => number;
		crust_test_handler: (sig: number) => number;
		crust_test_flags: (sig: number) => number;
		crust_test_set: (sig: number, handler: number, flags: number) => number;
	};
}

function probeSource(): string {
	if (!crashSource.includes(DECLARATION) || !crashSource.includes(ACTION_TYPE)) {
		throw new Error("the crash shim changed: the sigaction seam is no longer patchable");
	}
	return crashSource
		.replace(DECLARATION, `${DECLARATION}\n#define sigaction crust_fake_sigaction`)
		.replace(ACTION_TYPE, `${ACTION_TYPE}\n${FAKE}`);
}

let sourceFile: string;
let unit: Probe;
let dir: string;
let path: string;

beforeAll(async () => {
	const source = probeSource();
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	sourceFile = join(tmpdir(), `crust-crash-restore-${hash}.c`);
	await writeFile(sourceFile, source);
	unit = cc({
		source: sourceFile,
		symbols: {
			crust_crash_arm: { args: [P, I64], returns: I32 },
			crust_crash_disarm: { args: [], returns: I32 },
			crust_crash_armed: { args: [], returns: I32 },
			crust_test_fail_on: { args: [I32], returns: I32 },
			crust_test_handler: { args: [I32], returns: I32 },
			crust_test_flags: { args: [I32], returns: I32 },
			crust_test_set: { args: [I32, I64, I32], returns: I32 },
		},
	}) as unknown as Probe;
	dir = await mkdtemp(join(tmpdir(), "crust-crash-restore-"));
	path = join(dir, "record.crash");
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Every signal starts with a sentinel disposition that is not crust's and not SIG_DFL. */
function sentinel(): void {
	unit.symbols.crust_test_fail_on(0);
	for (const sig of SIGNALS) unit.symbols.crust_test_set(sig, 1000 + sig, 20 + sig);
}

function arm(): number {
	const bytes = new TextEncoder().encode(path);
	return Number(unit.symbols.crust_crash_arm(ptr(bytes), bytes.length) ?? -1);
}

describe("crash disposition ownership", () => {
	test("disarm restores every prior handler and its flags", () => {
		sentinel();
		expect(arm()).toBe(0);
		expect(unit.symbols.crust_crash_armed()).toBe(1);
		for (const sig of SIGNALS)
			expect(unit.symbols.crust_test_handler(sig)).not.toBe(1000 + sig);
		expect(Number(unit.symbols.crust_crash_disarm() ?? -1)).toBe(0);
		expect(unit.symbols.crust_crash_armed()).toBe(0);
		for (const sig of SIGNALS) {
			expect(unit.symbols.crust_test_handler(sig)).toBe(1000 + sig);
			expect(unit.symbols.crust_test_flags(sig)).toBe(20 + sig);
		}
	});

	test("a refusal on the third install rolls the first two back", () => {
		sentinel();
		unit.symbols.crust_test_fail_on(3);
		expect(arm()).toBe(3);
		expect(unit.symbols.crust_crash_armed()).toBe(0);
		for (const sig of SIGNALS) expect(unit.symbols.crust_test_handler(sig)).toBe(1000 + sig);
		// A later disarm has nothing saved, so it cannot clobber the restored dispositions.
		expect(Number(unit.symbols.crust_crash_disarm() ?? -1)).toBe(0);
		for (const sig of SIGNALS) expect(unit.symbols.crust_test_handler(sig)).toBe(1000 + sig);
	});

	test("a failed arm does not block a later arm", () => {
		sentinel();
		unit.symbols.crust_test_fail_on(2);
		expect(arm()).toBe(3);
		expect(arm()).toBe(0);
		expect(unit.symbols.crust_crash_armed()).toBe(1);
		expect(Number(unit.symbols.crust_crash_disarm() ?? -1)).toBe(0);
	});
});
