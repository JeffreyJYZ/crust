/**
 * A reader that misses close's join must not be reported closed, and must not leak a native slot.
 * The native join timeout cannot be reproduced on macOS, so these drive the JavaScript contract
 * against a fake shim; the C-side order and the export are asserted in `pty-reap-source.test.ts`.
 */
import { describe, expect, jest, test } from "bun:test";
import { at } from "./fake-bytes.ts";
import { PTY_CLOSE_DEADLINE_MS } from "@/plugins/pty-backend";
import type { PtyBackend, PtyTerminal } from "@/plugins/pty-backend";
import { createPtyPlugin } from "@/plugins/pty";
import { windowsPtyBackend } from "./pty-conpty.ts";
import type { WindowsPtyShim } from "./pty-ffi.ts";

const request = {
	shell: "cmd.exe",
	cols: 80,
	rows: 24,
	cwd: "C:\\",
	env: {},
	onData: (_bytes: Uint8Array) => {},
};

/** Replace the adapter's tick with a hand-driven one; no real 20 ms timer is left behind. */
async function withTick(run: (tick: () => void) => Promise<void> | void): Promise<void> {
	const original = globalThis.setInterval;
	let tick: (() => void) | undefined;
	(globalThis as unknown as { setInterval: typeof setInterval }).setInterval = ((
		fn: () => void,
	) => {
		tick = fn;
		return { unref() {} } as unknown as ReturnType<typeof setInterval>;
	}) as typeof setInterval;
	try {
		await run(() => tick?.());
	} finally {
		(globalThis as unknown as { setInterval: typeof setInterval }).setInterval = original;
	}
}

/** A shim whose close never joins; `reapResults` decides when the quarantined reader is gone. */
function stuck(
	late: Uint8Array,
	reapResults: number[],
): {
	shim: WindowsPtyShim;
	calls: string[];
} {
	const calls: string[] = [];
	const queue: Uint8Array[] = [];
	const shim: WindowsPtyShim = {
		shim_pty_load: () => 1,
		shim_pty_ready: () => 1,
		shim_pty_missing: () => "",
		shim_pty_reason: () => "the reader thread still holds the console",
		shim_pty_last_error: () => 0,
		shim_pty_open: () => 0,
		shim_pty_pid: () => 4242,
		shim_pty_read: (_index, dst, cap) => {
			const next = queue[0];
			if (!next) return 0;
			const take = Math.min(cap, next.length);
			at(dst, take).set(next.subarray(0, take));
			if (take === next.length) queue.shift();
			else queue[0] = next.subarray(take);
			return take;
		},
		shim_pty_write: (_index, _data, length) => length,
		shim_pty_resize: () => 1,
		shim_pty_state: () => 1,
		shim_pty_total: () => 0,
		shim_pty_exit_code: () => 9,
		shim_pty_kill: () => 1,
		shim_pty_close: () => {
			calls.push("close");
			return 0;
		},
		shim_pty_reap: () => {
			const result = reapResults.shift() ?? 0;
			calls.push(`reap:${result}`);
			if (result === 1) queue.push(late);
			return result;
		},
	};
	return { shim, calls };
}

describe("a ConPTY reader that missed the join", () => {
	test("stays unclosed with exit pending until a later reap succeeds", async () => {
		await withTick(async (tick) => {
			const late = Uint8Array.from([0x6f, 0x6b, 0x0a]);
			const { shim, calls } = stuck(late, [0, 1]);
			const seen: number[] = [];
			const terminal = windowsPtyBackend(() => shim).open({
				...request,
				onData: (bytes) => seen.push(...bytes),
			});
			let resolved = false;
			void terminal.exited.then(() => {
				resolved = true;
			});
			const closing = terminal.close();
			expect(terminal.closed).toBe(false);
			expect(terminal.cleanup).toBe("incomplete");
			tick();
			expect(resolved).toBe(false);
			expect(terminal.closed).toBe(false);
			tick();
			expect(await terminal.exited).toBe(9);
			expect(await closing).toBe("clean");
			expect(terminal.closed).toBe(true);
			expect(terminal.cleanup).toBe("clean");
			expect(seen).toEqual([...late]);
			expect(calls).toEqual(["close", "reap:0", "reap:1"]);
		});
	});

	test("a typed failure at the deadline stays retryable until the reader leaves", async () => {
		jest.useFakeTimers();
		try {
			await withTick(async (tick) => {
				const { shim, calls } = stuck(new Uint8Array(), []);
				const backend = windowsPtyBackend(() => shim);
				let terminal: PtyTerminal | undefined;
				const wrapped: PtyBackend = {
					open: (asked) => (terminal = backend.open(asked)),
				};
				const plugin = createPtyPlugin({ shell: "cmd.exe" }, "win32", wrapped);
				const opened = plugin.commands.open({ cols: 80, rows: 24 }, { emit: () => {} });
				const id = (opened as { id: string }).id;
				let resolved = false;
				void (terminal as PtyTerminal).exited.then(() => {
					resolved = true;
				});
				const first = plugin.commands.close({ id });
				let settled = false;
				void first.then(() => {
					settled = true;
				});
				await Promise.resolve();
				expect(settled).toBe(false);
				jest.advanceTimersByTime(PTY_CLOSE_DEADLINE_MS);
				await Promise.resolve();
				await Promise.resolve();
				// The plugin's own exit-await deadline is armed after the backend's close deadline.
				jest.advanceTimersByTime(PTY_CLOSE_DEADLINE_MS);
				expect(await first).toMatchObject({
					ok: false,
					code: "terminal-cleanup-incomplete",
				});
				expect(terminal?.closed).toBe(false);
				expect(resolved).toBe(false);
				// No give-up count: a later close reaps the same slot and genuinely succeeds.
				shim.shim_pty_reap = () => {
					calls.push("reap:1");
					return 1;
				};
				expect(await plugin.commands.close({ id })).toMatchObject({
					ok: true,
					closed: true,
					id,
				});
				expect(await terminal?.exited).toBe(9);
				expect(resolved).toBe(true);
				expect(terminal?.closed).toBe(true);
				tick();
			});
		} finally {
			jest.useRealTimers();
		}
	}, 15000);
});
