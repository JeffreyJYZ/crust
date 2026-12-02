/**
 * The emit half of `crust:shell`: one `shell-output` per line as it arrives, the ring's per-stream
 * bound on what a page is told, and the one-line-at-EOF case that the settle path used to repeat.
 * Kept apart from `shell-stream.test.ts` because that file is at the repo's 200-line cap and the cap
 * is split by responsibility, never by trimming a test.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { type ShellHarness, shellHarness } from "./shell-fixture";
import { SHELL_EMIT_LINES } from "./shell-stream";

let h: ShellHarness;

beforeEach(async () => {
	h = await shellHarness();
});

afterEach(async () => {
	await h.stop();
});

describe("shell streaming", () => {
	test("emits one shell-output per stdout line as it arrives", async () => {
		const { ctx, seen } = h.recorder();
		const spawned = await h.spawnWith({ program: "cat", stdin: "pipe" }, ctx);
		if (!spawned.ok) throw new Error(spawned.message);
		await h.callWith("write", { id: spawned.id, data: "one\ntwo\n" }, ctx);
		await h.callWith("close", { id: spawned.id }, ctx);
		await h.settled(spawned.id);
		expect(seen).toEqual([
			{
				event: "shell-output",
				data: { id: spawned.id, stream: "stdout", line: "one" },
			},
			{
				event: "shell-output",
				data: { id: spawned.id, stream: "stdout", line: "two" },
			},
		]);
	});

	test("a line on stderr carries stream: stderr", async () => {
		const { ctx, seen } = h.recorder();
		const spawned = await h.spawnWith({ program: "cat", args: ["nope.txt"] }, ctx);
		if (!spawned.ok) throw new Error(spawned.message);
		expect((await h.settled(spawned.id)).exitCode).toBe(1);
		expect(seen.length).toBe(1);
		expect(seen[0]?.event).toBe("shell-output");
		expect(seen[0]?.data.stream).toBe("stderr");
		expect(seen[0]?.data.line).toContain("nope.txt");
	});

	test("a sink stops at its budget and says so, while output keeps the newest 500", async () => {
		const { ctx, seen } = h.recorder();
		const spawned = await h.spawnWith({ program: "cat", stdin: "pipe" }, ctx);
		if (!spawned.ok) throw new Error(spawned.message);
		const text = `${Array.from({ length: 600 }, (_, n) => `n-${n}`).join("\n")}\n`;
		await h.callWith("write", { id: spawned.id, data: text }, ctx);
		await h.callWith("close", { id: spawned.id }, ctx);
		const out = await h.settled(spawned.id);
		const emitted = seen.filter((s) => s.event === "shell-output");
		expect(emitted).toHaveLength(SHELL_EMIT_LINES);
		expect(emitted[0]?.data.line).toBe("n-0");
		expect(emitted.at(-1)?.data.line).toBe(`n-${SHELL_EMIT_LINES - 1}`);
		const notice = seen.find((s) => s.event === "shell-truncated");
		expect(notice?.data).toMatchObject({
			stream: "stdout",
			emitted: SHELL_EMIT_LINES,
			dropped: 600 - SHELL_EMIT_LINES,
		});
		const kept = out.stdout.split("\n");
		expect(kept.length).toBe(500);
		expect(kept[0]).toBe("n-100");
	});

	test("a sink keeps emitting past the ring, so the last line arrives", async () => {
		// The shell passed no `emitEvicted`, so a `shell-output` subscriber received r-1…r-500 and
		// nothing more while the ring had already rotated to the newest 500. Both plugins now emit
		// the evicted line, so the sink and the ring agree about what was dropped.
		const { ctx, seen } = h.recorder();
		const spawned = await h.spawnWith({ program: "cat", stdin: "pipe" }, ctx);
		if (!spawned.ok) throw new Error(spawned.message);
		const text = `${Array.from({ length: 700 }, (_, n) => `r-${n + 1}`).join("\n")}\n`;
		await h.callWith("write", { id: spawned.id, data: text }, ctx);
		await h.callWith("close", { id: spawned.id }, ctx);
		const out = await h.settled(spawned.id);
		const emitted = seen.filter((s) => s.event === "shell-output").map((s) => s.data.line);
		expect(emitted).toHaveLength(SHELL_EMIT_LINES);
		expect(emitted.at(-1)).toBe(`r-${SHELL_EMIT_LINES}`);
		const kept = out.stdout.split("\n");
		expect(kept).toHaveLength(500);
		expect(kept[0]).toBe("r-201");
		expect(kept.at(-1)).toBe("r-700");
		const notice = seen.find((s) => s.event === "shell-truncated");
		expect(notice?.data).toMatchObject({ dropped: 700 - SHELL_EMIT_LINES });
	}, 15000);

	test("a write with no trailing newline is answered once, not twice", async () => {
		// `drain` flushed the partial line at EOF and left it in `partial`, so the settle callback
		// flushed the same line again: `printf abc` answered "abc\nabc".
		const { ctx, seen } = h.recorder();
		const spawned = await h.spawnWith({ program: "cat", stdin: "pipe" }, ctx);
		if (!spawned.ok) throw new Error(spawned.message);
		await h.callWith("write", { id: spawned.id, data: "abc" }, ctx);
		await h.callWith("close", { id: spawned.id }, ctx);
		const out = await h.settled(spawned.id);
		expect(out.stdout).toBe("abc");
		expect(seen.filter((s) => s.event === "shell-output").map((s) => s.data.line)).toEqual([
			"abc",
		]);
	}, 10000);
});
