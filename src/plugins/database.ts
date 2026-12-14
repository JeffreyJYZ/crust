/**
 * `crust:database`, a page-facing SQLite surface: open a named database, run SQL, read rows, close.
 *
 * `bun:sqlite` underneath, and the name rule lives in `database-name.ts` so a name can never be a
 * path. `readonly: true` opens the file read-only at the SQLite level, so a write fails in the
 * engine rather than depending on the plugin to refuse it.
 *
 * A statement that throws answers `{ ok: false, code: "sql-error", message }` carrying SQLite's own
 * message: a page branches on `ok`, and a rejected invoke with a stack tells it nothing. Arguments
 * are bound parameters, `args` is an array handed to `stmt.run(...)` / `.all(...)`; nothing is
 * ever interpolated into SQL, and a name, a number and a string all stay data.
 */

import { Database } from "bun:sqlite";
import {
	isFailure,
	readArgs,
	readHandle,
	readSql,
	sqlFailure,
	unknownHandle,
} from "./database-args.ts";
import { type DatabasePathOptions, databaseFile, ensureDatabaseFile } from "./database-name.ts";
import { prepareRead } from "./database-readonly.ts";
import { fileEffect, guardSql } from "./database-sql.ts";
import type {
	CloseResult,
	DatabaseCommands,
	ExecResult,
	GetResult,
	OpenArgs,
	OpenResult,
	QueryResult,
	SqlArgs,
	SqlFailure,
	SqlRow,
} from "./database-types.ts";
import { definePlugin, type PluginDefinition } from "./define";

export { isFailure, readSql, sqlFailure, unknownHandle } from "./database-args.ts";
export type { DatabasePathOptions } from "./database-name.ts";
export {
	DATABASE_SUFFIX,
	databaseFile,
	databaseRoot,
	ensureDatabaseFile,
} from "./database-name.ts";
export type {
	CloseResult,
	DatabaseCommands,
	ExecResult,
	GetResult,
	OpenArgs,
	OpenResult,
	QueryResult,
	SqlArgs,
	SqlFailure,
	SqlOutcome,
	SqlRow,
} from "./database-types.ts";

/**
 * The plugin. Handles are `db-<n>`, unique per plugin instance, and the map is the only thing a
 * page can name, so a handle from another app's process is not addressable.
 */
export function createDatabasePlugin(
	options: DatabasePathOptions = {},
): PluginDefinition<"database", DatabaseCommands> {
	const open = new Map<string, Database>();
	/** A readonly main handle may not open a second file through ATTACH either. */
	const readonlyHandles = new Set<string>();
	let next = 0;

	const handleOf = (db: Database): string => {
		const handle = `db-${++next}`;
		open.set(handle, db);
		return handle;
	};

	/** A handle's database, or the typed refusal, never a throw for a stale handle. */
	const find = (handle: unknown): Database | SqlFailure => {
		if (typeof handle !== "string" || handle === "") {
			return unknownHandle(String(handle));
		}
		const db = open.get(handle);
		return db ?? unknownHandle(handle);
	};

	return definePlugin({
		name: "database",
		commands: {
			open: async (args: OpenArgs): Promise<OpenResult | SqlFailure> => {
				// The args object is read before it is destructured: an absent payload is a
				// missing field, answered by the name check, never a TypeError.
				const { name, readonly } = readArgs(args);
				// SQLite opens the canonical path the scope checked, not the name's path with its
				// symlinks. The answer still names the path the caller asked for, as before.
				const opened = await ensureDatabaseFile(name, options, readonly === true);
				try {
					// A real read-only open: SQLite refuses a write on the file handle itself.
					const db = new Database(
						opened,
						readonly === true ? { readonly: true } : { create: true },
					);
					const handle = handleOf(db);
					if (readonly === true) readonlyHandles.add(handle);
					return {
						ok: true,
						handle,
						path: databaseFile(name, options),
						readonly: readonly === true,
					};
				} catch (error) {
					return sqlFailure(error);
				}
			},

			close: (args: { handle: string }): CloseResult | SqlFailure => {
				const handle = readHandle(args, "close");
				const db = find(handle);
				if (!(db instanceof Database)) return db;
				open.delete(handle);
				readonlyHandles.delete(handle);
				db.close();
				return { ok: true, handle };
			},

			exec: async (args: SqlArgs): Promise<ExecResult | SqlFailure> => {
				const read = readSql(args);
				if (isFailure(read)) return read;
				const handle = readHandle(args, "exec");
				const db = find(handle);
				if (!(db instanceof Database)) return db;
				const checked = await guardSql(read, options, readonlyHandles.has(handle));
				if (isFailure(checked)) return checked;
				try {
					const run = db.prepare(checked.sql).run(...(checked.bound as never[]));
					return {
						ok: true,
						changes: run.changes,
						lastInsertRowid: Number(run.lastInsertRowid),
					};
				} catch (error) {
					return sqlFailure(error);
				}
			},

			query: async (args: SqlArgs): Promise<QueryResult | SqlFailure> => {
				const read = readSql(args);
				if (isFailure(read)) return read;
				const handle = readHandle(args, "query");
				const db = find(handle);
				if (!(db instanceof Database)) return db;
				const checked = await guardSql(read, options, readonlyHandles.has(handle));
				if (isFailure(checked)) return checked;
				try {
					// The engine's readonly bit covers rows; a statement that reports readonly yet
					// rewrites the file passes it, so the file-level check runs first.
					const effect = fileEffect(checked.sql);
					if (effect !== undefined) return effect;
					const statement = prepareRead(db, checked.sql, "query");
					if (isFailure(statement)) return statement;
					const rows = statement.all(...(checked.bound as never[])) as SqlRow[];
					return { ok: true, rows };
				} catch (error) {
					return sqlFailure(error);
				}
			},

			get: async (args: SqlArgs): Promise<GetResult | SqlFailure> => {
				const read = readSql(args);
				if (isFailure(read)) return read;
				const handle = readHandle(args, "get");
				const db = find(handle);
				if (!(db instanceof Database)) return db;
				const checked = await guardSql(read, options, readonlyHandles.has(handle));
				if (isFailure(checked)) return checked;
				try {
					// The engine's readonly bit covers rows; a statement that reports readonly yet
					// rewrites the file passes it, so the file-level check runs first.
					const effect = fileEffect(checked.sql);
					if (effect !== undefined) return effect;
					const statement = prepareRead(db, checked.sql, "get");
					if (isFailure(statement)) return statement;
					const row = statement.get(...(checked.bound as never[])) as SqlRow | null;
					return { ok: true, row: row ?? null };
				} catch (error) {
					return sqlFailure(error);
				}
			},
		},
	});
}

/** The default registration: `~/Library/Application Support/crust/*.sqlite` until an app names itself. */
export const databasePlugin = createDatabasePlugin();
