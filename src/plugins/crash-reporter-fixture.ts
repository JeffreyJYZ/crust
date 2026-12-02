/**
 * The pieces `crust:crash-reporter`'s suites share: a temp root cleaned after each test, a guard that
 * says it is running without a process behind it, a native half that records every arm and disarm, and a
 * guard-written record. Split out so the reader suite and the install suite name one copy.
 */

import { afterEach } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CrashNative } from "@/plugins/crash-reporter";

const temps: string[] = [];

afterEach(async () => {
	while (temps.length > 0) await rm(temps.pop() as string, { recursive: true, force: true });
});

export async function tempDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-crash-reporter-"));
	temps.push(dir);
	return dir;
}

/** A guard that says it is running, without a process behind it. */
export const RUNNING = { running: () => true };

/** Records every arm and disarm, so the test can see the path the plugin chose. */
export function fakeNative(): { native: CrashNative; calls: string[] } {
	const calls: string[] = [];
	return {
		calls,
		native: {
			arm: (record) => {
				calls.push(`arm ${record}`);
				return { armed: true, status: 0, reason: "armed" };
			},
			disarm: () => {
				calls.push("disarm");
				return { armed: false, status: 0, reason: "disarmed" };
			},
		},
	};
}

/** A guard-written record: the guard's own five fields, plus the half that wrote it. */
export const crash = {
	type: "signal" as const,
	signal: "SIGSEGV",
	code: 1,
	address: "0x0",
	at: "2026-11-16T00:00:00.000Z",
	handler: "SIGSEGV",
	exitCode: 70,
};
