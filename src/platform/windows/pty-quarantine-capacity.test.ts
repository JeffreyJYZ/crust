/**
 * Four ConPTY slots held by readers that missed the join exhaust the shim. The fifth open is a
 * named `terminal-limit`, and one successful non-blocking reap makes a slot reusable again.
 */
import { describe, expect, test } from "bun:test";
import type { PtyTerminal } from "@/plugins/pty-backend";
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

function fullShim(): { shim: WindowsPtyShim; reap: () => number } {
	let used = 0;
	let reason = "";
	const shim: WindowsPtyShim = {
		shim_pty_load: () => 1,
		shim_pty_ready: () => 1,
		shim_pty_missing: () => "",
		shim_pty_reason: () => reason,
		shim_pty_last_error: () => 0,
		shim_pty_open: () => {
			if (used >= 4) {
				reason = "all four pseudo-consoles are in use";
				return -1;
			}
			return used++;
		},
		shim_pty_pid: () => 4242,
		shim_pty_read: () => 0,
		shim_pty_write: (_index, _data, length) => length,
		shim_pty_resize: () => 1,
		shim_pty_state: () => 0,
		shim_pty_total: () => 0,
		shim_pty_exit_code: () => 0,
		shim_pty_kill: () => 1,
		shim_pty_close: () => 1,
		shim_pty_reap: () => {
			if (used <= 0) return 0;
			used--;
			return 1;
		},
	};
	return { shim, reap: () => shim.shim_pty_reap(0) };
}

describe("quarantined ConPTY capacity", () => {
	test("four held slots exhaust the shim; reaping one makes it reusable", async () => {
		const { shim, reap } = fullShim();
		const backend = windowsPtyBackend(() => shim);
		const terminals: PtyTerminal[] = [];
		for (let i = 0; i < 4; i++) terminals.push(backend.open(request));
		let code: string | undefined;
		try {
			backend.open(request);
		} catch (error) {
			code = (error as { code?: string }).code;
		}
		expect(code).toBe("terminal-limit");
		expect(reap()).toBe(1);
		expect(() => backend.open(request)).not.toThrow();
		await Promise.all(terminals.map((terminal) => terminal.close()));
	});
});
