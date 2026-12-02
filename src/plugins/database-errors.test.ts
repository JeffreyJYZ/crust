/**
 * `crust:database`'s typed failures: a broken statement carries SQLite's own message through `exec`,
 * `query` and `get`, and a malformed payload answers `sql-error` rather than throwing at the bridge.
 * Split from `database.test.ts` for the line cap; same temp-root plumbing from `database-fixture.ts`.
 */

import { describe, expect, test } from "bun:test";

import type { SqlFailure } from "@/plugins/database";
import { call, opened, withPlugin } from "./database-fixture.ts";

describe("sql errors", () => {
	test("a broken statement answers a typed sql-error carrying SQLite's message", async () => {
		await withPlugin(async (plugin) => {
			const handle = await opened(plugin);
			for (const command of ["exec", "query", "get"] as const) {
				const result = await call<SqlFailure>(plugin, command, {
					handle,
					sql: "SELECT * FROM no_such_table",
				});
				expect(result.ok).toBe(false);
				expect(result.code).toBe("sql-error");
				expect(result.message).toContain("no_such_table");
			}
		});
	});

	test("a malformed payload answers sql-error rather than throwing", async () => {
		await withPlugin(async (plugin) => {
			const handle = await opened(plugin);
			expect(await call<SqlFailure>(plugin, "query", { handle, sql: "  " })).toMatchObject({
				ok: false,
				code: "sql-error",
			});
			expect(
				await call<SqlFailure>(plugin, "query", {
					handle,
					sql: "SELECT 1",
					args: "nope",
				}),
			).toMatchObject({ ok: false, code: "sql-error" });
		});
	});
});
