/**
 * `crust:shell`'s output plumbing: a bounded line ring per stream, the drain that fills it, and the liveness test `output`, `kill` and `list` share.
 * A ring is also the emit budget, so a chatty program can never turn streaming into an unbounded event flood.
 */

import { constants } from "node:os";

export const SHELL_OUTPUT_LINES = 500; // per stream; older lines drop, so a chatty program cannot grow it
const MAX_LINE = 8192; // a longer line is flushed in pieces, so a stream with no newline stays bounded

/**
 * Once the direct child exits, its inherited pipes may stay open because a background descendant holds
 * them. Settle when the drains go quiet, not on a fixed deadline measured from the exit: a large buffer
 * still arriving must keep the answer open, or the tail is dropped.
 */
export const OUTPUT_QUIET_MS = 100;

export interface Quiet {
	/** A chunk arrived: restart the quiet window for every waiter. */
	progress(): void;
	/** Both readers reached EOF: release every waiter now. */
	done(): void;
	/** Resolve on `done()`, or once no chunk has arrived for the quiet window. */
	wait(): Promise<void>;
	/** Called once when the idle window elapses or EOF arrives, so a drain can flush its partial line. */
	onSettle(callback: () => void): void;
}

interface Waiter {
	resolve: () => void;
	timer?: ReturnType<typeof setTimeout>;
}

/** One shared idle signal for both drains; every `output()` caller gets its own re-armable waiter. */
export function createQuiet(windowMs = OUTPUT_QUIET_MS): Quiet {
	let last = performance.now();
	let finished = false;
	let settled = false;
	const waiters = new Set<Waiter>();
	const callbacks: Array<() => void> = [];
	const fire = (): void => {
		if (settled) return;
		settled = true;
		for (const callback of callbacks) callback();
	};
	const release = (waiter: Waiter): void => {
		if (waiter.timer !== undefined) clearTimeout(waiter.timer);
		waiters.delete(waiter);
		fire();
		waiter.resolve();
	};
	const arm = (waiter: Waiter): void => {
		if (finished) {
			release(waiter);
			return;
		}
		const left = windowMs - (performance.now() - last);
		if (left <= 0) {
			release(waiter);
			return;
		}
		waiter.timer = setTimeout(() => release(waiter), left);
	};
	return {
		progress() {
			last = performance.now();
			if (finished) return;
			for (const waiter of waiters) {
				if (waiter.timer !== undefined) clearTimeout(waiter.timer);
				waiter.timer = undefined;
				arm(waiter);
			}
		},
		done() {
			finished = true;
			fire();
			for (const waiter of [...waiters]) release(waiter);
		},
		wait() {
			return new Promise<void>((resolve) => {
				const waiter: Waiter = { resolve };
				waiters.add(waiter);
				arm(waiter);
			});
		},
		onSettle(callback) {
			if (settled) callback();
			else callbacks.push(callback);
		},
	};
}

export type LineRing = {
	/** Keep a line; answer it as kept while the ring still has room, else `undefined`. */
	push(line: string): string | undefined;
	lines(): string[];
};

export function createLineRing(limit = SHELL_OUTPUT_LINES): LineRing {
	const kept: string[] = [];
	return {
		push(line) {
			const stored = line.length > MAX_LINE ? line.slice(0, MAX_LINE) : line;
			if (kept.length >= limit) {
				kept.shift();
				kept.push(stored);
				return undefined;
			}
			kept.push(stored);
			return stored;
		},
		lines: () => [...kept],
	};
}

/** A process whose stdin may be a pipe, depending on what `spawn` asked for. */
export type Child = Bun.Subprocess<"ignore" | "pipe", "pipe", "pipe">;

/** The page-facing sink `spawn` takes from its plugin context. */
export type Emit = (event: string, data: unknown) => void;

/** One `shell-output` payload: which process, which stream, and the line as kept. */
export interface ShellLine {
	id: string;
	stream: "stdout" | "stderr";
	line: string;
}

/** The per-line sink `spawn` hands the drain, or `undefined` when no page is listening. */
export function lineSink(
	emit: Emit | undefined,
	id: string,
	stream: ShellLine["stream"],
): ((line: string) => void) | undefined {
	if (emit === undefined) return undefined;
	return (line: string): void => emit("shell-output", { id, stream, line } satisfies ShellLine);
}

/** Read one stream to its end, keeping only complete lines in the ring and handing each kept one to `onKept`. */
export async function drain(
	stream: Child["stdout"],
	ring: LineRing,
	onKept?: (line: string) => void,
	quiet?: Quiet,
): Promise<void> {
	const keep = (line: string): void => {
		const stored = ring.push(line);
		if (stored !== undefined && onKept) onKept(stored);
	};
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let partial = "";
	// A descendant can keep the pipe from ever reaching EOF. When the readers go quiet, the bytes
	// held as an unfinished line still belong to the answer; flush them before `output()` reads the ring.
	quiet?.onSettle(() => {
		if (partial.length === 0) return;
		keep(partial);
		partial = "";
	});
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (value !== undefined && value.byteLength > 0) quiet?.progress();
		partial += decoder.decode(value, { stream: true });
		const rows = partial.split("\n");
		partial = rows.pop() ?? "";
		for (const row of rows) keep(row);
		if (partial.length > MAX_LINE) {
			keep(partial);
			partial = "";
		}
	}
	partial += decoder.decode();
	if (partial.length > 0) keep(partial);
}

/** A killed process reports a signal and no exit code, so either one means it is gone. */
export function finished(child: Child): boolean {
	return child.exitCode !== null || child.signalCode !== null;
}

/** Bun names a signal, or reports a raw number when it has no name. */
export function signalName(signal: Child["signalCode"]): string | null {
	if (signal === null || typeof signal === "string") return signal;
	const named = Object.entries(constants.signals).find(([, value]) => value === signal);
	return named ? named[0] : String(signal);
}
