/**
 * The launch half of crash reporting. Two bugs are pinned here: a guard that would not spawn was
 * swallowed with no log (an empty crash feature with no clue why), and the signal handlers were
 * only ever armed by a page's `crash-reporter.install`, so an app that never called it crashed on
 * the default disposition and recorded nothing.
 */

import { describe, expect, test } from "bun:test";

import { type CrashNative, armCrashPart, startCrashPart } from "@/runtime-crash-start.ts";

const NATIVE: CrashNative = {
	arm: () => ({ armed: true, reason: "armed" }),
	disarm: () => ({ armed: false, reason: "disarmed" }),
};

const RUNNING = { running: () => true };

/** Collect the warnings a call names, instead of printing them into the test log. */
function captured(run: () => void): string[] {
	const lines: string[] = [];
	const real = console.warn;
	console.warn = (line: string) => {
		lines.push(line);
	};
	try {
		run();
	} finally {
		console.warn = real;
	}
	return lines;
}

describe("startCrashPart", () => {
	test("arms the handlers at launch, before any page asks", () => {
		const records: string[] = [];
		const part = startCrashPart({
			root: "/tmp/crust-crash-root",
			record: "/tmp/crust-crash-root/crash-record.bin",
			start: () => RUNNING,
			native: {
				...NATIVE,
				arm: (record) => {
					records.push(record);
					return { armed: true, reason: "armed" };
				},
			},
			warn: () => {},
		});
		expect(records).toEqual(["/tmp/crust-crash-root/crash-record.bin"]);
		expect(part.armed).toBe(true);
		expect(part.guard).toBe(RUNNING);
	});

	/** A swallowed spawn failure reads as "no crashes"; the reason must reach the log. */
	test("a guard that will not spawn is named and leaves no guard", () => {
		let part: ReturnType<typeof startCrashPart> | undefined;
		const lines = captured(() => {
			part = startCrashPart({
				root: "/tmp/crust-crash-root",
				record: "/tmp/crust-crash-root/crash-record.bin",
				start: () => {
					throw new Error("appDataDir must be a non-empty string");
				},
				native: NATIVE,
				warn: (line) => console.warn(line),
			});
		});
		expect(part?.guard).toBeUndefined();
		expect(part?.armed).toBe(false);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("the guard did not start");
		expect(lines[0]).toContain("appDataDir must be a non-empty string");
	});

	/** Arming a handler no guard reads would promise a record nothing writes. */
	test("a guard that already exited is not armed", () => {
		let armed = 0;
		const part = startCrashPart({
			root: "/tmp/crust-crash-root",
			record: "/tmp/crust-crash-root/crash-record.bin",
			start: () => ({ running: () => false }),
			native: {
				...NATIVE,
				arm: () => {
					armed += 1;
					return { armed: true, reason: "armed" };
				},
			},
			warn: () => {},
		});
		expect(armed).toBe(0);
		expect(part.armed).toBe(false);
	});

	test("handlers that refuse to arm are named", () => {
		const lines: string[] = [];
		const part = startCrashPart({
			root: "/tmp/crust-crash-root",
			record: "/tmp/crust-crash-root/crash-record.bin",
			start: () => RUNNING,
			native: {
				...NATIVE,
				arm: () => ({ armed: false, reason: "refused: no such directory" }),
			},
			warn: (line) => lines.push(line),
		});
		expect(part.armed).toBe(false);
		expect(lines.join("\n")).toContain("refused: no such directory");
	});
});

describe("armCrashPart", () => {
	test("arms the handlers without spawning, and spawn starts one guard", () => {
		const records: string[] = [];
		let starts = 0;
		const arming = armCrashPart({
			root: "/tmp/crust-crash-root",
			record: "/tmp/crust-crash-root/crash-record.bin",
			start: () => {
				starts += 1;
				return RUNNING;
			},
			native: {
				...NATIVE,
				arm: (record) => {
					records.push(record);
					return { armed: true, reason: "armed" };
				},
			},
			warn: () => {},
		});
		expect(records).toEqual(["/tmp/crust-crash-root/crash-record.bin"]);
		expect(starts).toBe(0);
		expect(arming.armed).toBe(true);
		expect(arming.spawn()).toBe(RUNNING);
		// A second call answers the first guard instead of putting two writers on one token.
		expect(arming.spawn()).toBe(RUNNING);
		expect(starts).toBe(1);
	});

	test("a refused arm is named and spawn still answers the guard's own failure", () => {
		const lines: string[] = [];
		let starts = 0;
		const arming = armCrashPart({
			root: "/tmp/crust-crash-root",
			record: "/tmp/crust-crash-root/crash-record.bin",
			start: () => {
				starts += 1;
				throw new Error("appDataDir must be a non-empty string");
			},
			native: {
				...NATIVE,
				arm: () => ({ armed: false, reason: "refused: no such directory" }),
			},
			warn: (line) => lines.push(line),
		});
		expect(arming.armed).toBe(false);
		expect(lines.join("\n")).toContain("refused: no such directory");
		// The throw is the caller's to handle: the owner chose to spawn, so it sees why not.
		expect(() => arming.spawn()).toThrow("appDataDir must be a non-empty string");
		expect(starts).toBe(1);
	});
});
