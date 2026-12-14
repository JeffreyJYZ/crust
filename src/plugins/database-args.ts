/**
 * `crust:database`'s argument reading and its refusals. Split out of `database.ts` when that file
 * crossed the 200-line cap; the shapes stay in `database-types.ts`.
 *
 * Every refusal here is a value, never a throw: a malformed payload answers the same
 * `{ ok: false, code, message }` shape as a SQL error, so a page reads one answer either way.
 */

import { CrustError } from "../bridge/errors";
import type { SqlArgs, SqlFailure } from "./database-types.ts";

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The args object a command reads. Absent is the empty object, so a missing field is refused by
 * that field's own check; a non-object is the caller's error, never a destructure on undefined.
 */
export function readArgs(args: unknown, command: string): Record<string, unknown> {
	if (args === undefined || args === null) return {};
	if (typeof args !== "object") {
		throw new CrustError("bad-request", `database.${command}: arguments must be an object`);
	}
	return args as Record<string, unknown>;
}

/** A handle, refused by name when absent: a missing handle is malformed, not a stale one. */
export function readHandle(args: unknown, command: string): string {
	const value = readArgs(args, command).handle;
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
 * A statement and its bound values, or the refusal. `args` is an array and nothing is interpolated
 * into the SQL, so a value carrying a quote stays data.
 */
export function readSql(args: unknown): Sql | SqlFailure {
	const value = args as Partial<SqlArgs> | undefined;
	if (typeof value?.sql !== "string" || value.sql.trim() === "") {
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
