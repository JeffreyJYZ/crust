/**
 * `crust:pty`, a real pseudo-terminal a page drives: open a shell, write keystrokes, read its bytes, resize, close.
 *
 * The pty itself is the platform's: `Bun.Terminal` on POSIX (`pty-posix.ts`) and a ConPTY shim on
 * Windows (`platform/windows/pty-conpty.ts`). This file owns the handles, the argument readers and
 * the two events, so neither platform's spawn rule leaks into the other.
 * The host's `pty.shell` is what may run: a page's `program` is accepted only when it is that same
 * program, because an unconstrained login shell reachable from the webview is local command execution.
 * Every child goes through `child-reap`, so a terminal cannot outlive `quit()` or a dev restart's SIGTERM.
 */

import { installReapOnExit, trackChild } from "../child-reap.ts";
import {
	definePlugin,
	type NotImplemented,
	type PluginContext,
	type PluginDefinition,
} from "./define";
import { type OpenArgs, readId } from "./pty-args";
import {
	PTY_CLOSE_DEADLINE_MS,
	type PtyBackend,
	type PtyCleanup,
	type PtyTerminal,
} from "./pty-backend";
import { unknown } from "./pty-helpers.ts";
import { hostShell, windowsRefusal } from "./pty-host";
import { makeIoCommands, type ResizeOutcome, type WriteOutcome } from "./pty-io";
import {
	type Live,
	liveCount,
	MAX_LIVE_TERMINALS,
	openTerminal,
	pruneRecords,
} from "./pty-open.ts";

export { MAX_LIVE_TERMINALS } from "./pty-open.ts";

import { posixPtyBackend } from "./pty-posix";
import {
	isPtyFailure,
	ptyFailure,
	type PtyExit,
	type PtyFailure,
	type PtyOptions,
	TERMINAL_CLEANUP_INCOMPLETE,
} from "./pty-types";
import { signalName } from "./shell-stream";

/** What `signalName` reads: Bun's own `Signals` union, which a backend may answer as a plain string. */
type SignalCode = Parameters<typeof signalName>[0];

export type { PtyBackend, PtyTerminal } from "./pty-backend";
export type { ResizeOutcome, WriteOutcome } from "./pty-io";
export type { PtyData, PtyExit, PtyFailure, PtyOptions } from "./pty-types";

export type OpenOutcome = { ok: true; id: string; pid: number } | PtyFailure | NotImplemented;
export type CloseOutcome = { ok: true; closed: boolean; id: string } | PtyFailure;
export type ListOutcome = { ok: true; ids: string[] };

export type PtyCommands = {
	open: (args: OpenArgs, ctx?: PluginContext) => OpenOutcome;
	write: (args: { id: string; data: string }) => WriteOutcome;
	resize: (args: { id: string; cols: number; rows: number }) => ResizeOutcome;
	close: (args: { id: string }) => Promise<CloseOutcome>;
	list: () => ListOutcome;
};

export function createPtyPlugin(
	options: PtyOptions = {},
	os: string = process.platform,
	backend?: PtyBackend,
): PluginDefinition<"pty", PtyCommands> {
	const host = hostShell(options, os);
	// A platform with no pty answers by name rather than advertising a terminal that cannot open.
	const pty = backend ?? (os === "win32" ? undefined : posixPtyBackend());
	const terminals = new Map<string, Live>();
	let next = 0;
	// The same reap `shell` uses: quitting must not leave a shell running beside the next dev start.
	installReapOnExit();

	return definePlugin({
		name: "pty",
		commands: {
			open: (args: OpenArgs, ctx?: PluginContext): OpenOutcome => {
				const opened = openTerminal({
					pty,
					host,
					terminals,
					envPassthrough: options.envPassthrough,
					windowsRefusal,
					nextId: () => `pty-${++next}`,
				})(args, ctx);
				if (!opened.ok) return opened;
				const { id, record } = opened;
				const emit = ctx?.emit;
				void record.term.exited.then((code) => {
					// A page-initiated close is a termination, not the child own status. The ConPTY shim
					// reports a fabricated `exitCode: 0` before it terminates the process, so that path maps
					// to the same `{ exitCode: null, signal: "SIGTERM" }` POSIX already sends.
					emit?.("pty-exit", {
						id,
						exitCode: record.closing ? null : code,
						signal: record.closing
							? "SIGTERM"
							: signalName(record.term.signalCode as SignalCode),
					} satisfies PtyExit);
					// A shell that typed `exit` still owns a master fd and a handle entry. Release both and
					// prune the record, or `list()` keeps reporting a dead terminal as open.
					record.dead = true;
					// The child is already gone here; the backend's close is idempotent and bounded.
					void record.term.close().catch(() => {});
					pruneRecords(terminals);
				});
				trackChild(record.term);
				pruneRecords(terminals);
				return { ok: true, id, pid: record.term.pid };
			},
			...makeIoCommands(terminals),
			close: async (args): Promise<CloseOutcome> => {
				const asked = readId(args, "close");
				if (isPtyFailure(asked)) return asked;
				const record = terminals.get(asked.id);
				if (record === undefined) return unknown("close", asked.id);
				if (record.closed || record.dead || record.term.closed)
					return { ok: true, closed: false, id: asked.id };
				// Set before the native close: the `exited` handler reads it to report a termination
				// rather than a child status, including on Windows where close fabricates code 0.
				record.closing = true;
				let cleanup: PtyCleanup;
				try {
					// The promise resolves only once the child and its group are gone, or with an
					// explicit incomplete state at the backend's bounded deadline.
					cleanup = await record.term.close();
				} catch {
					cleanup = "incomplete";
				}
				// The child's exit handler prunes the reap set. Do not answer `closed: true` before it
				// ran, or a page sees a live entry in `liveChildren()` immediately after a close.
				const settled = await Promise.race([
					record.term.exited.then(
						() => true,
						() => false,
					),
					new Promise<boolean>((resolve) => {
						const timer = setTimeout(() => resolve(false), PTY_CLOSE_DEADLINE_MS);
						timer.unref?.();
					}),
				]);
				if (!settled || cleanup === "incomplete" || record.term.cleanup === "incomplete") {
					return ptyFailure(
						TERMINAL_CLEANUP_INCOMPLETE,
						`pty.close: ${record.id} still holds a native pty; try again`,
					);
				}
				record.closed = true;
				return { ok: true, closed: true, id: asked.id };
			},
			list: (): ListOutcome => ({
				ok: true,
				ids: [...terminals.values()]
					.filter((record) => !record.closed && !record.dead && !record.term.closed)
					.map((record) => record.id),
			}),
		},
	});
}
