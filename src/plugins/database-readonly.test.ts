/**
 * A page granted `query` or `get` but not `exec` must not be able to write. The refusal comes from
 * SQLite's own read-only statement bit, so `INSERT … RETURNING` and a CTE that writes are refused
 * even though their text begins with a harmless-looking keyword.
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	createDatabasePlugin,
	type ExecResult,
	type GetResult,
	type OpenResult,
	type QueryResult,
	type SqlFailure,
} from "@/plugins/database";

type Plugin = ReturnType<typeof createDatabasePlugin>;

async function writable(): Promise<{
	plugin: Plugin;
	handle: string;
	root: string;
}> {
	const root = await mkdtemp(join(tmpdir(), "crust-db-readonly-"));
	const plugin = createDatabasePlugin({ root });
	const open = (await plugin.commands.open({ name: "notes" })) as OpenResult | SqlFailure;
	if (open.ok !== true) throw new Error(`open refused: ${open.message}`);
	const made = (await plugin.commands.exec({
		handle: open.handle,
		sql: "CREATE TABLE t (v INTEGER)",
	})) as ExecResult;
	if (made.ok !== true) throw new Error("create refused");
	return { plugin, handle: open.handle, root };
}

describe("query and get are read-only by command, not by SQL text", () => {
	test("INSERT … RETURNING through query writes nothing and answers sql-error", async () => {
		const { plugin, handle, root } = await writable();
		try {
			const answer = (await plugin.commands.query({
				handle,
				sql: "INSERT INTO t (v) VALUES (7) RETURNING v",
			})) as QueryResult | SqlFailure;
			expect(answer.ok).toBe(false);
			if (answer.ok) throw new Error("unreachable");
			expect(answer.code).toBe("sql-error");
			expect(answer.message).toContain("database.query is read-only");
			const rows = (await plugin.commands.query({
				handle,
				sql: "SELECT v FROM t",
			})) as QueryResult;
			expect(rows.rows).toEqual([]);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a writing CTE through get is refused and leaves no row", async () => {
		const { plugin, handle, root } = await writable();
		try {
			const answer = (await plugin.commands.get({
				handle,
				sql: "WITH x(v) AS (SELECT 9) INSERT INTO t SELECT v FROM x RETURNING v",
			})) as GetResult | SqlFailure;
			expect(answer.ok).toBe(false);
			if (answer.ok) throw new Error("unreachable");
			expect(answer.code).toBe("sql-error");
			expect(answer.message).toContain("database.get is read-only");
			const rows = (await plugin.commands.query({
				handle,
				sql: "SELECT v FROM t",
			})) as QueryResult;
			expect(rows.rows).toEqual([]);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("SELECT, VALUES and a reading PRAGMA still work", async () => {
		const { plugin, handle, root } = await writable();
		try {
			expect(await plugin.commands.query({ handle, sql: "SELECT 1 AS n" })).toEqual({
				ok: true,
				rows: [{ n: 1 }],
			});
			expect(await plugin.commands.get({ handle, sql: "VALUES (2)" })).toEqual({
				ok: true,
				row: { column1: 2 },
			});
			const pragma = (await plugin.commands.query({
				handle,
				sql: "PRAGMA table_info(t)",
			})) as QueryResult | SqlFailure;
			expect(pragma.ok).toBe(true);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
