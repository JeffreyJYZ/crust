/**
 * The Windows shim owns a fixed slot table while the plugin advertises a larger live cap. The two
 * must agree at the edge a page sees: a refused open because the shim is full is a named
 * `terminal-limit`, not a generic spawn failure reported after the native side already said no.
 */
import { describe, expect, test } from "bun:test";
import { createPtyPlugin } from "@/plugins/pty";
import { windowsPtyBackend } from "./pty-conpty.ts";
import type { WindowsPtyShim } from "./pty-ffi.ts";
import { readShimPart } from "./shim-source.ts";

const CAPACITY = 4;
const request = { cols: 80, rows: 24 };
const ctx = { emit: () => {} };

function fullShim(capacity: number): { shim: WindowsPtyShim; opens: () => number } {
	let opened = 0;
	let reason = "";
	const shim: WindowsPtyShim = {
		shim_pty_load: () => 1,
		shim_pty_ready: () => 1,
		shim_pty_missing: () => "",
		shim_pty_reason: () => reason,
		shim_pty_last_error: () => 0,
		shim_pty_open: () => {
			if (opened >= capacity) {
				reason = "all four pseudo-consoles are in use";
				return -1;
			}
			return opened++;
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
		shim_pty_reap: () => 1,
	};
	return { shim, opens: () => opened };
}

describe("Windows terminal capacity", () => {
	test("the declared Windows cap matches the shim's slot table", () => {
		expect(readShimPart("63_pty.c")).toContain(`#define SHIM_PTY_MAX ${CAPACITY}`);
	});

	test("the plugin refuses the fifth terminal before the shim is asked", () => {
		const { shim, opens } = fullShim(CAPACITY);
		const plugin = createPtyPlugin(
			{ shell: "cmd.exe" },
			"win32",
			windowsPtyBackend(() => shim),
		);
		for (let i = 0; i < CAPACITY; i++) {
			expect(plugin.commands.open(request, ctx)).toMatchObject({ ok: true });
		}
		expect(plugin.commands.open(request, ctx)).toMatchObject({
			ok: false,
			code: "terminal-limit",
		});
		expect(opens()).toBe(CAPACITY);
	});

	test("a shim that is full answers terminal-limit rather than spawn-failed", () => {
		const { shim } = fullShim(2);
		const plugin = createPtyPlugin(
			{ shell: "cmd.exe" },
			"win32",
			windowsPtyBackend(() => shim),
		);
		for (let i = 0; i < 2; i++) {
			expect(plugin.commands.open(request, ctx)).toMatchObject({ ok: true });
		}
		expect(plugin.commands.open(request, ctx)).toMatchObject({
			ok: false,
			code: "terminal-limit",
		});
	});
});
