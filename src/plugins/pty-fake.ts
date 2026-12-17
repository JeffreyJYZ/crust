/**
 * The stand-in ConPTY backend shared by the Windows arm test and the plugin lifecycle tests. It runs
 * on macOS: the real console is proven on a Windows runner (`scripts/windows/pty.ts`), and what these
 * tests own is the plugin's side of the contract, frames, lifecycle, argument readers and handle map.
 */

import type { PtyBackend, PtyCleanup, PtyOpenRequest, PtyTerminal } from "./pty-backend";

export interface FakePty {
	backend: PtyBackend;
	requests: PtyOpenRequest[];
	writes: string[];
	resized: Array<{ cols: number; rows: number }>;
	closes: number;
	/** Flip to `incomplete` to model a native close that could not release its handle. */
	setCleanup(value: PtyCleanup): void;
	data(bytes: Uint8Array): void;
	finish(code: number): void;
}

export function fakePty(): FakePty {
	const requests: PtyOpenRequest[] = [];
	const writes: string[] = [];
	const resized: Array<{ cols: number; rows: number }> = [];
	let closes = 0;
	let resolveExit: (code: number) => void = () => {};
	const exited = new Promise<number>((resolve) => {
		resolveExit = resolve;
	});
	let request: PtyOpenRequest | undefined;
	let code: number | null = null;
	let cleanup: PtyCleanup = "clean";
	const terminal: PtyTerminal = {
		pid: 777,
		get closed() {
			return closes > 0;
		},
		get cleanup() {
			return cleanup;
		},
		get exitCode() {
			return code;
		},
		signalCode: null,
		exited,
		write: (data) => {
			writes.push(data);
			return Buffer.byteLength(data, "utf8");
		},
		resize: (cols, rows) => void resized.push({ cols, rows }),
		close: async () => {
			// The plugin's exit handler also closes on exit; only the first call is a page close.
			if (closes === 0) {
				closes++;
				// A close ends the stand-in child, so the plugin's exit await settles as it does in a
				// real backend. An explicit `finish(code)` first still wins with its own status.
				if (code === null) {
					code = 0;
					resolveExit(0);
				}
			}
			return cleanup;
		},
		kill: () => {},
	};
	return {
		backend: {
			open: (asked) => {
				requests.push(asked);
				request = asked;
				return terminal;
			},
		},
		requests,
		writes,
		resized,
		get closes() {
			return closes;
		},
		setCleanup: (value) => void (cleanup = value),
		data: (bytes) => request?.onData(bytes),
		finish: (value) => {
			code = value;
			resolveExit(value);
		},
	};
}

/** A context that records emitted events, for assertions on `pty-data` and `pty-exit`. */
export function ptyEvents(): {
	ctx: { emit(event: string, data: unknown): void };
	events: Array<{ event: string; data: unknown }>;
} {
	const events: Array<{ event: string; data: unknown }> = [];
	return {
		ctx: {
			emit: (event, data) => void events.push({ event, data }),
		},
		events,
	};
}
