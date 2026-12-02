/**
 * C-4: `pty`'s record cap bounds only *dead* terminals, so a page that opens and never closes them was
 * unbounded — 200 opens produced 200 live `Bun.Terminal`s and subprocesses. The live cap refuses by
 * name. Driven through an injected backend on purpose: a real pty per open would put 32 subprocesses in
 * the process-wide reap set and race the real-pty suite, which is a property of the test, not the cap.
 */

import { describe, expect, test } from "bun:test";
import { createPtyPlugin, MAX_LIVE_TERMINALS } from "@/plugins/pty";
import type { PtyBackend, PtyTerminal } from "@/plugins/pty-backend";

/** A stand-in terminal: opens, never exits on its own, and reports a close it was asked for. */
function fakeBackend(): { backend: PtyBackend; opens: () => number } {
	let opens = 0;
	let next = 0;
	const backend = {
		open: (): PtyTerminal => {
			opens++;
			const id = `fake-term-${++next}`;
			return {
				cols: 80,
				rows: 24,
				exited: new Promise<number>(() => {}),
				write: () => {},
				resize: () => {},
				close: () => {},
				output: new ReadableStream<Uint8Array>({ start() {} }),
			} as unknown as PtyTerminal & { id: string };
		},
	} as unknown as PtyBackend;
	return { backend, opens: () => opens };
}

describe("pty live terminal cap", () => {
	test("open refuses past the live cap with a named failure", () => {
		const { backend, opens } = fakeBackend();
		const plugin = createPtyPlugin({ shell: "/bin/sh" }, "darwin", backend);
		const ctx = { emit: () => {} };
		for (let n = 0; n < MAX_LIVE_TERMINALS; n++) {
			const answer = plugin.commands.open({ cols: 80, rows: 24 }, ctx);
			expect(answer).toMatchObject({ ok: true });
		}
		const refused = plugin.commands.open({ cols: 80, rows: 24 }, ctx);
		expect(refused).toMatchObject({ ok: false, code: "terminal-limit" });
		expect((refused as { message: string }).message).toContain(String(MAX_LIVE_TERMINALS));
		// The cap is what refused it: no extra terminal was opened past the bound.
		expect(opens()).toBe(MAX_LIVE_TERMINALS);
	});

	test("closing one frees a slot", () => {
		const { backend, opens } = fakeBackend();
		const plugin = createPtyPlugin({ shell: "/bin/sh" }, "darwin", backend);
		const ctx = { emit: () => {} };
		const opened: string[] = [];
		for (let n = 0; n < MAX_LIVE_TERMINALS; n++) {
			const answer = plugin.commands.open({ cols: 80, rows: 24 }, ctx);
			if (!answer.ok) throw new Error(`open ${n} refused: ${answer.message}`);
			opened.push(answer.id);
		}
		const victim = opened.pop() as string;
		plugin.commands.close({ id: victim });
		expect(plugin.commands.open({ cols: 80, rows: 24 }, ctx)).toMatchObject({
			ok: true,
		});
	});
});
