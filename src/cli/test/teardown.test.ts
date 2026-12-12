/**
 * Teardown order, proven with fakes: every effect is injected, so the call
 * log is the whole proof and no real process is ever signalled.
 */
import { describe, expect, test } from "bun:test";
import { alivePid, signalGroup, teardownRun, type TeardownIO } from "./teardown.ts";

describe("teardown", () => {
	test("teardown order is kill, reap, restore, proven with fakes in that call order", async () => {
		const calls: string[] = [];
		const alive = new Set([11, 22]);
		const io: TeardownIO = {
			signalGroup: (pid, signal) => {
				calls.push(`kill:${pid}:${signal}`);
			},
			// SIGTERM takes a moment: the pids are still in the table at the first reap poll and
			// leave while it waits, which is what makes the reap step observable here.
			isAlive: (pid) => alive.has(pid),
			sleep: async (ms) => {
				calls.push(`sleep:${ms}`);
				alive.clear();
			},
			restore: async () => {
				calls.push("restore");
			},
			graceMs: 100,
			settleMs: 50,
			pollMs: 50,
		};
		const survivors = await teardownRun([{ pid: 11 }, { pid: 22 }], io);
		expect(survivors).toEqual([]);
		// Exactly kill, reap, restore: both SIGTERMs in target order, one reap poll, then the
		// restore — which runs only after the reap has seen every pid gone.
		expect(calls).toEqual(["kill:11:SIGTERM", "kill:22:SIGTERM", "sleep:50", "restore"]);
	});

	test("a survivor gets SIGKILL, is returned by pid, and restore still runs last", async () => {
		const calls: string[] = [];
		const io: TeardownIO = {
			signalGroup: (pid, signal) => {
				calls.push(`kill:${pid}:${signal}`);
			},
			isAlive: (pid) => pid === 22,
			sleep: async () => undefined,
			restore: async () => {
				calls.push("restore");
			},
			graceMs: 20,
			settleMs: 20,
			pollMs: 10,
		};
		const survivors = await teardownRun([{ pid: 11 }, { pid: 22 }], io);
		expect(survivors).toEqual([22]);
		expect(calls).toContain("kill:22:SIGKILL");
		expect(calls).not.toContain("kill:11:SIGKILL");
		expect(calls.at(-1)).toBe("restore");
	});

	test("a throwing group kill still signals every later target", async () => {
		const calls: string[] = [];
		const io: TeardownIO = {
			signalGroup: (pid, signal) => {
				calls.push(`kill:${pid}:${signal}`);
				if (pid === 11) throw new Error("no such group");
			},
			isAlive: () => false,
			sleep: async () => undefined,
			restore: () => undefined,
			graceMs: 10,
			settleMs: 10,
			pollMs: 5,
		};
		expect(await teardownRun([{ pid: 11 }, { pid: 22 }], io)).toEqual([]);
		expect(calls).toEqual(["kill:11:SIGTERM", "kill:22:SIGTERM"]);
	});

	test("a pid whose exit already settled is never signalled, so a recycled pid is safe", async () => {
		const calls: string[] = [];
		const io: TeardownIO = {
			signalGroup: (pid, signal) => {
				calls.push(`kill:${pid}:${signal}`);
			},
			isAlive: () => true,
			sleep: async () => undefined,
			restore: () => undefined,
			graceMs: 10,
			settleMs: 10,
			pollMs: 5,
		};
		const survivors = await teardownRun(
			[{ pid: 11, exited: Promise.resolve(0) }, { pid: 22 }],
			io,
		);
		expect(calls).not.toContain("kill:11:SIGTERM");
		expect(calls).toContain("kill:22:SIGTERM");
		expect(survivors).toEqual([22]);
	});

	test("signalGroup falls back to the child when the group kill is refused", () => {
		const calls: string[] = [];
		const kill = ((pid: number, signal?: string) => {
			calls.push(`${pid}:${signal ?? ""}`);
			if (pid < 0) throw new Error("no such group");
			return true;
		}) as unknown as typeof process.kill;
		signalGroup(42, "SIGTERM", kill);
		expect(calls).toEqual(["-42:SIGTERM", "42:SIGTERM"]);
		expect(alivePid(42, kill)).toBe(true);
		const gone = (() => {
			throw new Error("no such process");
		}) as unknown as typeof process.kill;
		expect(alivePid(42, gone)).toBe(false);
	});
});
