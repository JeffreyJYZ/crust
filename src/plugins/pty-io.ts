/** The `write` and `resize` half of `crust:pty`, split from the command registry's line cap. */

import { type ResizeArgs, readResize, readWrite, type WriteArgs } from "./pty-args";
import { shut, unknown } from "./pty-helpers.ts";
import { isPtyFailure, type Live, type PtyFailure } from "./pty-types";

export type WriteOutcome = { ok: true; bytes: number } | PtyFailure;
export type ResizeOutcome = { ok: true; id: string; cols: number; rows: number } | PtyFailure;

export function makeIoCommands(terminals: Map<string, Live>): {
	write: (args: WriteArgs) => WriteOutcome;
	resize: (args: ResizeArgs) => ResizeOutcome;
} {
	return {
		write: (args): WriteOutcome => {
			const parsed = readWrite(args);
			if (isPtyFailure(parsed)) return parsed;
			const record = terminals.get(parsed.id);
			if (record === undefined) return unknown("write", parsed.id);
			if (record.closed || record.dead || record.term.closed) return shut("write", parsed.id);
			try {
				return { ok: true, bytes: record.term.write(parsed.data) };
			} catch (error) {
				return shut("write", parsed.id, error);
			}
		},
		resize: (args): ResizeOutcome => {
			const parsed = readResize(args);
			if (isPtyFailure(parsed)) return parsed;
			const record = terminals.get(parsed.id);
			if (record === undefined) return unknown("resize", parsed.id);
			if (record.closed || record.dead || record.term.closed)
				return shut("resize", parsed.id);
			try {
				record.term.resize(parsed.cols, parsed.rows);
			} catch (error) {
				return shut("resize", parsed.id, error);
			}
			return {
				ok: true,
				id: parsed.id,
				cols: parsed.cols,
				rows: parsed.rows,
			};
		},
	};
}
