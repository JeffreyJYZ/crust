/**
 * The worker side of `crust:database`. It owns every `Database` and every statement step, so a
 * recursive query cannot delay the bridge's event loop or a native timer. The plugin keeps the
 * handles and the path checks; this side only answers primitive commands by message id.
 */
import { Database } from "bun:sqlite";

import { isFailure, sqlFailure, unknownHandle } from "./database-args.ts";
import { MAX_QUERY_ROWS } from "./database-limits.ts";
import { prepareRead } from "./database-readonly.ts";
import type { SqlFailure, SqlRow } from "./database-types.ts";
import type { DatabaseReply, DatabaseRequest } from "./database-worker-protocol.ts";

const connections = new Map<string, Database>();
let next = 0;

const handleOf = (db: Database): string => {
	const handle = `db-${++next}`;
	connections.set(handle, db);
	return handle;
};

const find = (handle: string): Database | SqlFailure =>
	connections.get(handle) ?? unknownHandle(handle);

function answer(request: DatabaseRequest): DatabaseReply {
	const { id, command } = request;
	try {
		if (command === "open") {
			const db = new Database(request.file, request.readOnly ? { readonly: true } : { create: true });
			return { id, kind: "result", value: { ok: true, handle: handleOf(db) } };
		}
		const db = find(request.handle);
		if (isFailure(db)) return { id, kind: "failure", failure: db };
		if (command === "close") {
			connections.delete(request.handle);
			db.close();
			return { id, kind: "result", value: { ok: true, handle: request.handle } };
		}
		const bound = request.bound as never[];
		if (command === "exec") {
			const run = db.prepare(request.sql).run(...bound);
			return {
				id,
				kind: "result",
				value: {
					ok: true,
					changes: run.changes,
					lastInsertRowid: Number(run.lastInsertRowid),
				},
			};
		}
		const statement = prepareRead(db, request.sql, command);
		if (isFailure(statement)) return { id, kind: "failure", failure: statement };
		if (command === "get") {
			const row = statement.get(...bound) as SqlRow | null;
			return { id, kind: "result", value: { ok: true, row: row ?? null } };
		}
		const rows: SqlRow[] = [];
		for (const row of statement.iterate(...bound)) {
			if (rows.length === MAX_QUERY_ROWS) {
				return {
					id,
					kind: "error",
					code: "too-large",
					message:
						`database.query: result exceeds ${MAX_QUERY_ROWS} rows; ` +
						"narrow the query or paginate before asking for it",
				};
			}
			rows.push(row as SqlRow);
		}
		return { id, kind: "result", value: { ok: true, rows } };
	} catch (error) {
		return { id, kind: "failure", failure: sqlFailure(error) };
	}
}

const scope = globalThis as unknown as {
	onmessage: ((event: MessageEvent<DatabaseRequest>) => void) | null;
	postMessage: (reply: DatabaseReply) => void;
};

scope.onmessage = (event): void => {
	scope.postMessage(answer(event.data));
};
