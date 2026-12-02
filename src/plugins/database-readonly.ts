/**
 * `database.query` and `database.get` are read-only **by command**, not by inspecting SQL text.
 * A leading `SELECT` is no guarantee: `INSERT … RETURNING` and a CTE that writes both yield rows to
 * `.all()`/`.get()` and apply the change while the statement is stepped. SQLite classifies each
 * prepared statement itself (`sqlite3_stmt_readonly`, surfaced as `Statement.readonly`), so that bit
 * is the boundary: `WITH` and `PRAGMA` that only read pass, anything that writes is refused.
 */
import { type Statement } from "bun:sqlite";

import { type Database } from "bun:sqlite";
import { sqlFailure } from "./database-args.ts";
import type { SqlFailure } from "./database-types.ts";

/** Prepare a statement for a read command, or return the typed refusal a page branches on. */
export function prepareRead(
	db: Database,
	sql: string,
	command: "query" | "get",
): Statement | SqlFailure {
	const statement = db.prepare(sql);
	if (statement.readonly) return statement;
	return sqlFailure(
		new Error(
			`database.${command} is read-only — use database.exec to change data; ` +
				"this command may not write, even through INSERT … RETURNING or a CTE",
		),
	);
}
