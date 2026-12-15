/**
 * `crust:pty` on Windows: ConPTY as the pty `Bun.Terminal` cannot be.
 *
 * The C unit (`shim/63_pty.c` + `64_pty_io.c`) owns the pseudo-console, two pipe pairs and a reader
 * thread; this file turns that into the plugin's `PtyBackend`: open one slot, poll its ring, type
 * into it, resize it, and close it so no conhost outlives the app.
 *
 * Polled, not callback: `ReadFile` on a console pipe blocks until the child writes, and the only
 * thread JavaScript may block is none of them. 20 ms is one frame at 50 Hz, a keystroke echo lands
 * well inside the time a person can notice, and an idle terminal costs one shim call per tick.
 */
import { ptr } from "bun:ffi";
import type { PtyBackend, PtyOpenRequest, PtyTerminal } from "@/plugins/pty-backend";
import { PTY_CAPACITY, terminalLimitError } from "@/plugins/pty-capacity.ts";
import { cstring } from "./cstring.ts";
import { conptyShim, type WindowsPtyShim } from "./pty-ffi.ts";

/** One read's ceiling, matching `PTY_FRAME_BYTES`: a flood becomes many frames, not one giant one. */
const READ_BYTES = 8192;
/** One tick at 50 Hz. */
const POLL_MS = 20;
/**
 * One tick drains at most this many frames. The C ring already drops its oldest byte when full, so
 * a flood that outruns the page loses bytes at the source; a bounded loop keeps that flood from
 * holding the JS pump with an unbounded `for(;;)`. Frames still leave the ring in order, so the
 * bytes that do arrive reach the page in the terminal's own order.
 */
const MAX_DRAIN_FRAMES = 8;

/**
 * The shim's slot table. Each slot owns a 64 KiB ring, a reader thread, a ConPTY host and four
 * handles; four simultaneous shells are enough for one app without spending a host process per tab.
 * The C's `SHIM_PTY_MAX` is guarded against this number by `pty-capacity.test.ts`.
 */
export const WINDOWS_PTY_MAX = 4;

/** Why `open` refused, in the C's own words, a machine missing an export names the export. */
function refuseOpen(shim: WindowsPtyShim): string {
	const missing = shim.shim_pty_missing();
	if (missing) return `ConPTY is not available: kernel32!${missing} did not resolve`;
	const reason = shim.shim_pty_reason() ?? "shim_pty_open refused without a reason";
	const code = Number(shim.shim_pty_last_error());
	return code === 0 ? reason : `${reason} [${code}]`;
}

/**
 * `CreateProcessW` with CREATE_UNICODE_ENVIRONMENT takes a UTF-16 block of `KEY=VALUE` entries,
 * separated by one NUL and ended by two. The order must be case-insensitive Unicode (code-unit)
 * order; `localeCompare` is locale-aware and fails that rule. Windows also rejects a name containing
 * `=` (the hidden `=C:` drive variables Bun exposes in `process.env`), so those are dropped.
 */
export function environmentBlock(env: Record<string, string>): Uint8Array {
	const names = Object.keys(env)
		.filter((key) => key.length > 0 && !key.includes("=") && !key.includes("\0"))
		.sort((a, b) => {
			const left = a.toUpperCase();
			const right = b.toUpperCase();
			if (left !== right) return left < right ? -1 : 1;
			// Case-insensitive ties still need a stable ordinal order; Windows uses Unicode order.
			return a < b ? -1 : a > b ? 1 : 0;
		});
	const entries = names.map((key) => `${key}=${String(env[key] ?? "").replace(/\0/g, "")}`);
	// One NUL between entries, two at the end, including when there are no entries.
	return new Uint8Array(Buffer.from(`${entries.join("\0")}\0\0`, "utf16le"));
}

function openTerminal(shim: WindowsPtyShim, request: PtyOpenRequest): PtyTerminal {
	if (Number(shim.shim_pty_load()) !== 1) throw new Error(refuseOpen(shim));
	const index = Number(
		shim.shim_pty_open(
			cstring(request.shell),
			cstring(request.args ?? ""),
			cstring(request.cwd),
			environmentBlock(request.env),
			request.cols,
			request.rows,
		),
	);
	if (index < 0) {
		const message = refuseOpen(shim);
		const reason = shim.shim_pty_reason() ?? "";
		throw reason.includes("pseudo-consoles are in use")
			? terminalLimitError(message)
			: new Error(message);
	}
	const pid = Number(shim.shim_pty_pid(index));
	if (pid <= 0) {
		shim.shim_pty_close(index);
		throw new Error("ConPTY opened a console whose process has no pid");
	}
	let closed = false;
	let finished = false;
	let code: number | null = null;
	let resolveExit: (value: number) => void = () => {};
	const exited = new Promise<number>((resolve) => {
		resolveExit = resolve;
	});
	const buffer = new Uint8Array(READ_BYTES);

	// Everything the reader thread has collected, in order; a page that stops polling loses the
	// oldest bytes in the C ring rather than blocking the console.
	const drain = (): void => {
		for (let frame = 0; frame < MAX_DRAIN_FRAMES; frame++) {
			const got = Number(shim.shim_pty_read(index, ptr(buffer), READ_BYTES));
			if (got <= 0) return;
			request.onData(buffer.slice(0, got));
		}
	};

	const finish = (): void => {
		if (finished) return;
		finished = true;
		clearInterval(timer);
		// The child's handle can signal while its reader thread is still copying the last pipe bytes
		// into the ring. Close joins that thread, so a drain after it is the first one that can be
		// complete. The shim keeps the ring readable until that drain has emptied it.
		shim.shim_pty_close(index);
		drain();
		code = Number(shim.shim_pty_exit_code(index));
		closed = true;
		resolveExit(code);
	};

	const tick = (): void => {
		drain();
		if (Number(shim.shim_pty_state(index)) === 1) finish();
	};
	const timer = setInterval(tick, POLL_MS);
	// A pty does not by itself keep the process alive: the app's own window and bridge do.
	timer.unref?.();

	return {
		pid,
		get closed() {
			return closed;
		},
		get exitCode() {
			return code;
		},
		// Windows ends a process with an exit code, never a POSIX signal.
		signalCode: null,
		exited,
		write: (data) => {
			const bytes = Buffer.from(data, "utf8");
			const wrote = Number(shim.shim_pty_write(index, bytes, bytes.length));
			if (wrote < 0) throw new Error(shim.shim_pty_reason() ?? "the console refused a write");
			return wrote;
		},
		resize: (cols, rows) => {
			if (Number(shim.shim_pty_resize(index, cols, rows)) !== 1) {
				throw new Error(shim.shim_pty_reason() ?? "the console refused a resize");
			}
		},
		close: () => {
			// `finish` is the only close path: it joins the reader, drains, then resolves `exited`,
			// so a page close and a natural exit deliver the same complete output.
			finish();
		},
		kill: () => {
			if (!finished) shim.shim_pty_kill(index);
		},
	};
}

/**
 * The backend the Windows arm of `featurePlugins` passes to `createPtyPlugin`. `load` is a
 * parameter so the adapter is testable against a fake symbol table off Windows.
 */
export function windowsPtyBackend(load: () => WindowsPtyShim = conptyShim): PtyBackend {
	return {
		open: (request) => openTerminal(load(), request),
		[PTY_CAPACITY]: WINDOWS_PTY_MAX,
	} as PtyBackend;
}
