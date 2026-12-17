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
import type { PtyBackend, PtyCleanup, PtyOpenRequest, PtyTerminal } from "@/plugins/pty-backend";
import { PTY_CAPACITY, terminalLimitError } from "@/plugins/pty-capacity.ts";
import { cstring } from "./cstring.ts";
import { boundedClose, cleanupControl } from "./pty-cleanup.ts";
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

// Re-exported from its own file so existing callers keep one import path.
import { environmentBlock } from "./pty-env.ts";
export { environmentBlock } from "./pty-env.ts";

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
	let code: number | null = null;
	let resolveExit: (value: number) => void = () => {};
	const exited = new Promise<number>((resolve) => {
		resolveExit = resolve;
	});
	let resolveClose: (value: PtyCleanup) => void = () => {};
	const closeDone = new Promise<PtyCleanup>((resolve) => {
		resolveClose = resolve;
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

	const cleanup = cleanupControl(shim, index);

	// The child's handle can signal while its reader thread is still copying the last pipe bytes
	// into the ring. Close joins that thread, so a drain after it is the first one that can be
	// complete. The shim keeps the ring readable until that drain has emptied it.
	const settle = (): void => {
		drain();
		code = Number(shim.shim_pty_exit_code(index));
		closed = true;
		clearInterval(timer);
		resolveExit(code);
		resolveClose("clean");
	};

	// No `finished` latch on a failed close: a quarantined slot is retried by the tick and by every
	// later `close`, so recovery stays reachable until the reader really leaves.
	const finish = (): void => {
		if (closed) return;
		if (cleanup.state === "incomplete") {
			if (cleanup.reap() === 1) settle();
			return;
		}
		if (cleanup.close() === 1) settle();
	};

	const tick = (): void => {
		try {
			if (cleanup.state === "incomplete") {
				if (cleanup.reap() === 1) settle();
				return;
			}
			drain();
			if (Number(shim.shim_pty_state(index)) === 1) finish();
		} catch {
			// A failed poll must not escape into the timer; stop rather than spin on a broken shim.
			clearInterval(timer);
		}
	};
	const timer = setInterval(tick, POLL_MS);
	// A pty does not by itself keep the process alive: the app's own window and bridge do.
	timer.unref?.();

	return {
		pid,
		get closed() {
			return closed;
		},
		get cleanup() {
			return cleanup.state;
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
			// `finish` is the only close path: it joins the reader or starts the non-blocking reap,
			// and the promise resolves only when a settled slot has delivered its final bytes.
			finish();
			return boundedClose(closeDone);
		},
		kill: () => {
			if (!closed && cleanup.state !== "incomplete") shim.shim_pty_kill(index);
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
