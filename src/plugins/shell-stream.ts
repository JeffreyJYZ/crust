/**
 * `crust:shell`'s output plumbing: a bounded line ring per stream, the drain that fills it, and the liveness test `output`, `kill` and `list` share.
 * A ring is also the emit budget, so a chatty program can never turn streaming into an unbounded event flood.
 */

import { constants } from "node:os";

import type { Quiet } from "./shell-quiet";

export { createQuiet, OUTPUT_MAX_MS, OUTPUT_QUIET_MS, type Quiet } from "./shell-quiet";

export const SHELL_OUTPUT_LINES = 500; // per stream; older lines drop, so a chatty program cannot grow it
const MAX_LINE = 8192; // a longer line is flushed in pieces, so a stream with no newline stays bounded

export type LineRing = {
	/** Keep a line; answer it as kept while the ring still has room, else `undefined`. */
	push(line: string): string | undefined;
	/** Take the newest line back, so a continuation can finish it instead of splitting it. */
	pop(): string | undefined;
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
		pop: () => kept.pop(),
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
type ByteStream = ReadableStream<Uint8Array<ArrayBufferLike>>;

/**
 * How many lines one stream may hand its sink. The ring is the flood guard for `output()`, which
 * reads it on demand; a *sink* is an unbounded event stream, so a chatty program would otherwise turn
 * a 700-line burst into 700 events. Past this, the drain stops emitting and reports the drop once, so
 * the subscriber knows its stream ended and why, instead of silently receiving a prefix.
 */
export const SHELL_EMIT_LINES = 500;

/** The one event a sink receives when its stream was longer than the emit budget. */
export interface ShellTruncated {
	id: string;
	stream: ShellLine["stream"];
	emitted: number;
	/** Lines that arrived after the budget was spent; the ring still holds the newest of them. */
	dropped: number;
}

export async function drain(
	stream: ByteStream | null,
	ring: LineRing,
	onKept?: (line: string) => void,
	quiet?: Quiet,
	/**
	 * Keep the ring and the sink agreeing about what a subscriber saw. With this set, a line the ring
	 * had to evict is still emitted until the sink's own budget is spent, and then one `truncated`
	 * callback reports the drop. `output()` reads the ring, which is unaffected either way.
	 */
	emitEvicted = false,
	/** Called once, after the last emitted line, when the emit budget was exhausted. */
	onTruncated?: (emitted: number, dropped: number) => void,
): Promise<void> {
	if (stream === null) return;
	let emitted = 0;
	let dropped = 0;
	const emitLine = (line: string): void => {
		if (emitted < SHELL_EMIT_LINES) {
			emitted++;
			onKept?.(line);
			return;
		}
		dropped++;
	};
	const keep = (line: string): void => {
		const stored = ring.push(line);
		if (stored !== undefined) {
			emitLine(stored);
			return;
		}
		if (emitEvicted) emitLine(line);
	};
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let partial = "";
	let resumed = false;
	// A descendant can keep the pipe from ever reaching EOF. When the readers go quiet, the bytes
	// held as an unfinished line still belong to the answer; flush them before `output()` reads the ring.
	quiet?.onSettle(() => {
		if (partial.length === 0) return;
		keep(partial);
		partial = "";
		// A settle no longer ends the stream (see `keepReading`), so the next chunk can be the rest
		// of this line: it is taken back out of the ring and finished as one line, not split in two.
		resumed = true;
	});
	// The ceiling releases waiters while a descendant still writes. Stop reading then: the bytes
	// already decoded are in the ring, and an uncancelled reader would hold the pipe forever.
	quiet?.onCancel(() => {
		void reader.cancel().catch(() => undefined);
	});
	for (;;) {
		let done: boolean;
		let value: Uint8Array<ArrayBufferLike> | undefined;
		try {
			const chunk = await reader.read();
			done = chunk.done;
			value = chunk.value;
		} catch {
			break;
		}
		if (done) break;
		if (value !== undefined && value.byteLength > 0) quiet?.progress();
		if (resumed) {
			partial = (ring.pop() ?? "") + decoder.decode(value, { stream: true });
			resumed = false;
		} else {
			partial += decoder.decode(value, { stream: true });
		}
		const rows = partial.split("\n");
		partial = rows.pop() ?? "";
		for (const row of rows) keep(row);
		if (partial.length > MAX_LINE) {
			keep(partial);
			partial = "";
		}
	}
	partial += decoder.decode();
	// Cleared on the flush, so the settle callback above cannot emit the same line a second time
	// when EOF arrives before the quiet window does.
	if (partial.length > 0) {
		keep(partial);
		partial = "";
	}
	if (dropped > 0) onTruncated?.(emitted, dropped);
}

/**
 * A view of `quiet` for a drain whose rows must survive a window settle: the wait still ends at the
 * window, but only a ceiling cancels the reader. A stalled consumer is not a silent writer, so a
 * chunk that arrives after the settle is still the caller's output and still lands in the ring.
 */
export function keepReading(quiet: Quiet): Quiet {
	return {
		...quiet,
		onCancel: (callback) =>
			quiet.onCancel(() => {
				if (quiet.truncated()) callback();
			}),
	};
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
