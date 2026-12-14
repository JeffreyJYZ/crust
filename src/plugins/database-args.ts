/**
 * `crust:database`'s argument reading and its refusals. Split out of `database.ts` when that file
 * crossed the 200-line cap; the shapes stay in `database-types.ts`.
 *
 * A missing or non-string `sql`/`handle` is an argument mistake, refused as `bad-request` before
 * the engine is touched. A SQL mistake or an engine failure still answers the typed
 * `{ ok: false, code, message }` value, so a page reads one answer for every statement outcome.
 */

import { CrustError } from "../bridge/errors";
import type { SqlFailure } from "./database-types.ts";

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The fields of a command's payload. Absent or not an object reads as no fields at all, so a
 * missing field is refused by the check that names it, never a destructure on undefined.
 */
export function readArgs(args: unknown): Record<string, unknown> {
	return typeof args === "object" && args !== null ? (args as Record<string, unknown>) : {};
}

/** A handle, refused by name when absent: a missing handle is malformed, not a stale one. */
export function readHandle(args: unknown, command: string): string {
	const value = readArgs(args).handle;
	if (typeof value !== "string" || value === "") {
		throw new CrustError(
			"bad-request",
			`database.${command}: "handle" must be a non-empty string`,
		);
	}
	return value;
}

/** A thrown statement, as the typed refusal a page branches on. */
export function sqlFailure(error: unknown): SqlFailure {
	return { ok: false, code: "sql-error", message: text(error) };
}

/** A handle that was closed or never opened, not a SQL error, and never a throw. */
export function unknownHandle(handle: string): SqlFailure {
	return {
		ok: false,
		code: "unknown-handle",
		message: `database: no open handle "${handle}", it was closed, or never opened`,
	};
}

export interface Sql {
	sql: string;
	bound: unknown[];
}

/**
 * A statement and its bound values, or the refusal. A missing or non-string `sql` is the caller's
 * argument mistake and throws `bad-request`; a blank statement, a non-array `args` or an engine
 * failure is a SQL mistake and answers the typed value. `args` is an array and nothing is
 * interpolated into the SQL, so a value carrying a quote stays data.
 */
export function readSql(args: unknown): Sql | SqlFailure {
	const value = readArgs(args);
	if (typeof value.sql !== "string") {
		throw new CrustError("bad-request", 'database: "sql" must be a non-empty string');
	}
	if (value.sql.trim() === "") {
		return {
			ok: false,
			code: "sql-error",
			message: 'database: "sql" must be a non-empty string',
		};
	}
	const bound = value.args ?? [];
	if (!Array.isArray(bound)) {
		return {
			ok: false,
			code: "sql-error",
			message: 'database: "args" must be an array of bound values',
		};
	}
	return { sql: value.sql, bound };
}

/** Narrow a `T | SqlFailure` read so the failure arm is not re-checked field by field. */
export const isFailure = (value: unknown): value is SqlFailure =>
	typeof value === "object" && value !== null && (value as SqlFailure).ok === false;
