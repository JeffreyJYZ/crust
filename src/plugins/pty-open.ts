/**
 * `pty.open`: the refusals, the live cap, and the record it registers. Kept apart from `pty.ts` so the
 * command registry stays under the repo's 200-line cap, and because "may this terminal exist at all"
 * is one decision that reads better in one place than inline in a command table.
 */

import { childEnv } from "./child-env";
import type { NotImplemented, PluginContext } from "./define";
import { type OpenArgs, readOpen } from "./pty-args";
import { backendCapacity, errorCode, TERMINAL_LIMIT } from "./pty-capacity.ts";
import type { PtyBackend, PtyTerminal } from "./pty-backend";
import { homeDir } from "./pty-helpers.ts";
import { sameProgram } from "./pty-host";
import { frameSink } from "./pty-stream";
import { type PtyFailure, ptyFailure } from "./pty-types";

/** The live rows a page is holding, and the two caps that bound them. */
export interface Live {
	id: string;
	term: PtyTerminal;
	closed: boolean;
	closing: boolean;
	dead: boolean;
}

/** Closed handles kept so a late `write` still answers `terminal-closed` rather than unknown. */
export const MAX_RECORDS = 64;

/** Live terminals one app may hold at once; past this `open` refuses by name. */
export const MAX_LIVE_TERMINALS = 32;

/** Terminals that are neither closed nor dead: the rows a page is actually holding open. */
export function liveCount(terminals: Map<string, Live>): number {
	let live = 0;
	for (const record of terminals.values()) {
		if (!record.closed && !record.dead) live++;
	}
	return live;
}

/** Drop closed and dead rows once the record map passes its cap. */
export function pruneRecords(terminals: Map<string, Live>): void {
	for (const [id, record] of terminals) {
		if (terminals.size <= MAX_RECORDS) return;
		if (record.closed || record.dead) terminals.delete(id);
	}
}

export type Opened =
	{ ok: true; id: string; pid: number; record: Live } | PtyFailure | NotImplemented;

export function openTerminal(deps: {
	pty: PtyBackend | undefined;
	host: string;
	terminals: Map<string, Live>;
	envPassthrough: readonly string[] | undefined;
	windowsRefusal(): PtyFailure | NotImplemented;
	nextId(): string;
}): (args: OpenArgs, ctx?: PluginContext) => Opened {
	const { pty, host, terminals, envPassthrough, windowsRefusal, nextId } = deps;
	const capacity = Math.min(MAX_LIVE_TERMINALS, backendCapacity(pty) ?? MAX_LIVE_TERMINALS);
	return (args, ctx) => {
		if (pty === undefined) return windowsRefusal();
		const parsed = readOpen(args);
		if ("code" in parsed) return parsed;
		// A page that opens terminals and never closes them is unbounded: the record cap prunes only
		// closed rows, so 200 live opens were 200 live terminals and subprocesses. Refuse past the
		// live cap by name, so the caller is told instead of watching `list()` grow.
		if (liveCount(terminals) >= capacity)
			return ptyFailure(
				TERMINAL_LIMIT,
				`pty.open: ${capacity} terminals are already open; close one first (pty.list names them)`,
			);
		if (parsed.program !== undefined && !sameProgram(parsed.program, host)) {
			return ptyFailure(
				"program-not-allowed",
				`pty.open: ${JSON.stringify(parsed.program)} is not the terminal this app declared; ` +
					`the host's \`pty.shell\` alone decides what runs (${host})`,
			);
		}
		const id = nextId();
		const sink = frameSink(ctx?.emit, id);
		let term: PtyTerminal;
		try {
			term = pty.open({
				shell: host,
				cols: parsed.cols,
				rows: parsed.rows,
				cwd: homeDir(),
				// The third launch path uses the same explicit environment as shell and sidecar.
				env: childEnv({ TERM: "xterm-256color" }, envPassthrough),
				onData: (bytes) => void sink(bytes),
			});
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			// The backend's own table can fill before the app's cap, for example when a record was
			// pruned but its native slot is still draining. Name that refusal, do not bury it.
			if (errorCode(error) === TERMINAL_LIMIT)
				return ptyFailure(
					TERMINAL_LIMIT,
					`pty.open: ${capacity} terminals are already open; close one first (pty.list names them): ${detail}`,
				);
			return ptyFailure("spawn-failed", `pty.open: ${JSON.stringify(host)}: ${detail}`);
		}
		const record: Live = {
			id,
			term,
			closed: false,
			closing: false,
			dead: false,
		};
		terminals.set(id, record);
		return { ok: true, id, pid: term.pid, record };
	};
}
