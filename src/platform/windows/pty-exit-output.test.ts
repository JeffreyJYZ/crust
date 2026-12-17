/**
 * A child can write a final burst and exit before the poll observes it. The reader thread may still
 * be copying when the process handle signals, so `exited` must not complete before a drain that
 * follows the native close and its reader join.
 */
import { describe, expect, test } from "bun:test";
import { at } from "./fake-bytes.ts";
import { windowsPtyBackend } from "./pty-conpty.ts";
import type { WindowsPtyShim } from "./pty-ffi.ts";

function lateShim(late: Uint8Array): WindowsPtyShim {
	const states: number[] = [0, 1];
	const queue: Uint8Array[] = [];
	return {
		shim_pty_load: () => 1,
		shim_pty_ready: () => 1,
		shim_pty_missing: () => "",
		shim_pty_reason: () => "",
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
		shim_pty_state: () => (states.length > 0 ? (states.shift() as number) : 1),
		shim_pty_total: () => 0,
		shim_pty_exit_code: () => 7,
		shim_pty_kill: () => 1,
		// The reader finishes during the join and appends the burst after the exit was signalled.
		shim_pty_close: () => {
			queue.push(late);
			return 1;
		},
		shim_pty_reap: () => 1,
	};
}

describe("output buffered at exit", () => {
	test("bytes delivered during the native close reach onData before exited resolves", async () => {
		const late = Uint8Array.from([0x62, 0x79, 0x65, 0x0a]);
		const order: string[] = [];
		const seen: number[] = [];
		const original = globalThis.setInterval;
		let tick: (() => void) | undefined;
		(globalThis as unknown as { setInterval: typeof setInterval }).setInterval = ((
			fn: () => void,
		) => {
			tick = fn;
			return { unref() {} } as unknown as ReturnType<typeof setInterval>;
		}) as typeof setInterval;
		try {
			const terminal = windowsPtyBackend(() => lateShim(late)).open({
				shell: "cmd.exe",
				args: "",
				cwd: "C:\\",
				env: {},
				cols: 80,
				rows: 24,
				onData: (bytes) => {
					seen.push(...bytes);
					order.push("data");
				},
			});
			void terminal.exited.then(() => order.push("exit"));
			tick?.();
			expect(seen).toEqual([]);
			tick?.();
			const code = await terminal.exited;
			void terminal.close(); // what the plugin's exit handler does
			expect(code).toBe(7);
			expect(seen).toEqual([...late]);
			expect(order).toEqual(["data", "exit"]);
		} finally {
			(globalThis as unknown as { setInterval: typeof setInterval }).setInterval = original;
		}
	});
});
