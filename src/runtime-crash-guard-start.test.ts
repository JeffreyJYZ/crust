/**
 * The guard's identity source: the kernel's own start time for a pid, read in-process. A pid that
 * is gone answers undefined, which the guard reads as "no identity", and a live pid answers the
 * same string twice, which is what makes the reuse check meaningful.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processStartTime, watchCrashTarget } from "@/runtime-crash-guard.ts";

const roots: string[] = [];

afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe("processStartTime", () => {
	test("a live pid answers the same start time twice", () => {
		const first = processStartTime(process.pid);
		expect(first).toBeString();
		expect(processStartTime(process.pid)).toBe(first as string);
	});

	test("a pid above any pid_max has no start time", () => {
		// 2^31-1 is past macOS's 99999 and Linux's largest configurable pid_max (4194304).
		expect(processStartTime(2147483647)).toBeUndefined();
	});

	test("a start time from an earlier process is recognised as stale", async () => {
		const root = await mkdtemp(join(tmpdir(), "crust-guard-start-"));
		roots.push(root);
		const token = "token-abc";
		await writeFile(join(root, "crash-guard.token"), token, { mode: 0o600 });
		// The pid is this live process, but the recorded start time is not its own, exactly the
		// shape a reused pid leaves behind. The real reader must disagree and end the watch.
		const outcome = await Promise.race([
			watchCrashTarget({
				pid: process.pid,
				root,
				token,
				since: "0.1",
				identity: processStartTime,
			}).then(() => "stopped"),
			Bun.sleep(1000).then(() => "timeout"),
		]);
		expect(outcome).toBe("stopped");
	});
});
