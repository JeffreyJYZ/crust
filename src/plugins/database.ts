/**
 * `crust:database`, a page-facing SQLite surface: open a named database, run SQL, read rows, close.
 *
 * `bun:sqlite` underneath, and the name rule lives in `database-name.ts` so a name can never be a
 * path. `readonly: true` opens the file read-only at the SQLite level, so a write fails in the
 * engine rather than depending on the plugin to refuse it.
 *
 * Names and statements are checked here, on the bridge thread. Only the primitive calls that step
 * SQLite run in a worker, so a slow query cannot delay an invoke or a native timer. Handles stay
 * here too, which keeps `close` synchronous and a stale handle a typed refusal.
 */
import { CrustError } from "../bridge/errors";
import {
	isFailure,
	readArgs,
	readHandle,
	readSql,
	sqlFailure,
	unknownHandle,
} from "./database-args.ts";
import { MAX_OPEN_CONNECTIONS } from "./database-limits.ts";
import { type DatabasePathOptions, databaseFile, ensureDatabaseFile } from "./database-name.ts";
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
} from "./database-types.ts";
import { createDatabaseWorker } from "./database-worker-client.ts";
import { definePlugin, type PluginDefinition } from "./define";

export { isFailure, readSql, sqlFailure, unknownHandle } from "./database-args.ts";
export { MAX_OPEN_CONNECTIONS, MAX_QUERY_ROWS } from "./database-limits.ts";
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

export interface DatabasePlugin extends PluginDefinition<"database", DatabaseCommands> {
	/** Terminate this instance's worker, closing every connection it owns. Idempotent. */
	dispose(): void;
}

/** A plugin instance owns one worker and one global connection count, per app, not per path. */
export function createDatabasePlugin(options: DatabasePathOptions = {}): DatabasePlugin {
	const handles = new Set<string>();
	const readonlyHandles = new Set<string>();
	const worker = createDatabaseWorker();

	/** A stale handle never reaches the worker, so `close` stays typed and idempotent. */
	const invalid = (handle: string): SqlFailure | undefined =>
		handles.has(handle) ? undefined : unknownHandle(handle);

	const definition = definePlugin({
		name: "database",
		commands: {
			open: async (args: OpenArgs): Promise<OpenResult | SqlFailure> => {
				// The args object is read before it is destructured: an absent payload is a
				// missing field, answered by the name check, never a TypeError.
				const { name, readonly } = readArgs(args);
				if (handles.size >= MAX_OPEN_CONNECTIONS) {
					throw new CrustError(
						"too-many-requests",
						`database: ${MAX_OPEN_CONNECTIONS} open connections is the per-app limit, ` +
							"close a handle before opening another",
					);
				}
				// SQLite opens the canonical path the scope checked, not the name's path with its
				// symlinks. The answer still names the path the caller asked for, as before.
				const opened = await ensureDatabaseFile(name, options, readonly === true);
				try {
					const result = await worker.request<
						{ ok: true; handle: string } | SqlFailure
					>({ command: "open", file: opened, readOnly: readonly === true });
					if (isFailure(result)) return result;
					handles.add(result.handle);
					if (readonly === true) readonlyHandles.add(result.handle);
					return {
						ok: true,
						handle: result.handle,
						path: databaseFile(name, options),
						readonly: readonly === true,
					};
				} catch (error) {
					if (error instanceof CrustError) throw error;
					return sqlFailure(error);
				}
			},

			close: (args: { handle: string }): CloseResult | SqlFailure => {
				const handle = readHandle(args, "close");
				const refusal = invalid(handle);
				if (refusal !== undefined) return refusal;
				handles.delete(handle);
				readonlyHandles.delete(handle);
				worker.post({ command: "close", handle });
				return { ok: true, handle };
			},

			exec: async (args: SqlArgs): Promise<ExecResult | SqlFailure> => {
				const read = readSql(args);
				if (isFailure(read)) return read;
				const handle = readHandle(args, "exec");
				const refusal = invalid(handle);
				if (refusal !== undefined) return refusal;
				const checked = await guardSql(read, options, readonlyHandles.has(handle));
				if (isFailure(checked)) return checked;
				return await worker.request<ExecResult | SqlFailure>({
					command: "exec",
					handle,
					sql: checked.sql,
					bound: checked.bound,
				});
			},

			query: async (args: SqlArgs): Promise<QueryResult | SqlFailure> => {
				const read = readSql(args);
				if (isFailure(read)) return read;
				const handle = readHandle(args, "query");
				const refusal = invalid(handle);
				if (refusal !== undefined) return refusal;
				const checked = await guardSql(read, options, readonlyHandles.has(handle));
				if (isFailure(checked)) return checked;
				// The engine's readonly bit covers rows; a statement that reports readonly yet
				// rewrites the file passes it, so the file-level check runs first.
				const effect = fileEffect(checked.sql);
				if (effect !== undefined) return effect;
				return await worker.request<QueryResult | SqlFailure>({
					command: "query",
					handle,
					sql: checked.sql,
					bound: checked.bound,
				});
			},

			get: async (args: SqlArgs): Promise<GetResult | SqlFailure> => {
				const read = readSql(args);
				if (isFailure(read)) return read;
				const handle = readHandle(args, "get");
				const refusal = invalid(handle);
				if (refusal !== undefined) return refusal;
				const checked = await guardSql(read, options, readonlyHandles.has(handle));
				if (isFailure(checked)) return checked;
				// The engine's readonly bit covers rows; a statement that reports readonly yet
				// rewrites the file passes it, so the file-level check runs first.
				const effect = fileEffect(checked.sql);
				if (effect !== undefined) return effect;
				return await worker.request<GetResult | SqlFailure>({
					command: "get",
					handle,
					sql: checked.sql,
					bound: checked.bound,
				});
			},
		},
	});
	return {
		...definition,
		dispose: () => {
			handles.clear();
			readonlyHandles.clear();
			worker.dispose();
		},
	};
}

/** The default registration: `~/Library/Application Support/crust/*.sqlite` until an app names itself. */
export const databasePlugin = createDatabasePlugin();
