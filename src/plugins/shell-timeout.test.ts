/**
 * A caller must be able to bound one `shell.output` call, and no call may block forever. A child
 * spawned with `stdin: "pipe"` that blocks on read (`cat`) never exits, so a bare `await` on the
 * process is an unbounded wait the page could not escape: there was no `timeoutMs` and no default.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { OutputOutcome } from "./shell";
import { ALLOW, shellHarness } from "./shell-fixture";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

describe("shell.output is bounded", () => {
	test("a child blocked on its stdin answers the ring with timedOut, not a hang", async () => {
		const h = await shellHarness({ allow: ALLOW });
		try {
			const id = await h.id({ program: "cat", stdin: "pipe" });
			const started = Date.now();
			const out = await h.call<OutputOutcome>("output", {
				id,
				timeoutMs: 300,
			});
			const waited = Date.now() - started;
			expect(out).toMatchObject({
				ok: true,
				timedOut: true,
				exitCode: null,
			});
			expect(waited).toBeLessThan(2000);
			// The process is untouched: the call ended, the program did not.
			expect(await h.call<{ ids: string[] }>("list", {})).toMatchObject({
				ids: [id],
			});
		} finally {
			await h.stop();
		}
	}, 10000);

	test("a default bound exists, so a caller that passes none still returns", async () => {
		const h = await shellHarness({ allow: ALLOW, outputTimeoutMs: 200 });
		try {
			const id = await h.id({ program: "cat", stdin: "pipe" });
			const out = await Promise.race([
				h.call<OutputOutcome>("output", { id }),
				sleep(3000).then(() => "hung" as const),
			]);
			expect(out).not.toBe("hung");
			expect(out).toMatchObject({ ok: true, timedOut: true });
		} finally {
			await h.stop();
		}
	}, 10000);

	test("bytes written before the bound are in the answer", async () => {
		const h = await shellHarness({ allow: ALLOW });
		const pidFile = join(h.root, "blocked.pid");
		try {
			const id = await h.id({ program: "cat", stdin: "pipe" });
			await h.call("write", { id, data: "before\n" });
			const out = await h.call<OutputOutcome>("output", {
				id,
				timeoutMs: 400,
			});
			expect((out as Extract<OutputOutcome, { ok: true }>).stdout).toBe("before");
			expect(out).toMatchObject({ timedOut: true });
		} finally {
			if (existsSync(pidFile)) await readFile(pidFile, "utf8").catch(() => "");
			await h.stop();
		}
	}, 10000);
});
