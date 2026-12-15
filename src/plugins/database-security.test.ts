/**
 * Regressions for the three resource bounds on `crust:database`: connection count, bridge-thread
 * responsiveness and result size. The slow query and the wide result are generated in SQLite, so
 * neither needs a fixture file larger than the test itself.
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CrustError } from "@/bridge/errors";
import {
	createDatabasePlugin,
	MAX_OPEN_CONNECTIONS,
	MAX_QUERY_ROWS,
	type OpenResult,
	type QueryResult,
	type SqlFailure,
} from "@/plugins/database";
import { call, opened, withPlugin } from "./database-fixture.ts";

async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-database-security-"));
}

/** Bun's `.rejects.toMatchObject` stalls on the CrustError a worker reply throws; assert by hand. */
async function refusal(promise: Promise<unknown>): Promise<CrustError> {
	try {
		await promise;
	} catch (error) {
		if (error instanceof CrustError) return error;
		throw error;
	}
	throw new Error("expected a named refusal");
}

const recursive = (count: number, shape: "sum" | "rows"): string => {
	const body =
		shape === "sum"
			? "SELECT sum(x) AS total FROM c"
			: "SELECT x FROM c";
	return `WITH RECURSIVE c(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM c WHERE x<${count}) ${body}`;
};

describe("connection bound", () => {
	test("the per-app cap holds, and a close frees a slot", async () => {
		await withPlugin(async (plugin) => {
			const handles: string[] = [];
			for (let i = 0; i < MAX_OPEN_CONNECTIONS; i++) {
				const result = await call<OpenResult | SqlFailure>(plugin, "open", {
					name: `cap-${i}`,
				});
				if (result.ok !== true) throw new Error(`open ${i} refused: ${result.message}`);
				handles.push(result.handle);
			}
			const refused = await refusal(call(plugin, "open", { name: "over-cap" }));
			expect(refused.code).toBe("too-many-requests");
			expect(await call(plugin, "close", { handle: handles[0]! })).toMatchObject({ ok: true });
			const reopened = await call<OpenResult | SqlFailure>(plugin, "open", {
				name: "over-cap",
			});
			expect(reopened.ok).toBe(true);
		});
	});

	test("dispose closes every connection and clears the handle set", async () => {
		const root = await scratch();
		try {
			const plugin = createDatabasePlugin({ root });
			const handle = await opened(plugin);
			plugin.dispose();
			plugin.dispose();
			expect(
				await call<SqlFailure>(plugin, "query", { handle, sql: "SELECT 1" }),
			).toMatchObject({ ok: false, code: "unknown-handle" });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});

describe("a query does not block the bridge thread", () => {
	test("a 200 ms recursive query lets a 20 ms timer fire first", async () => {
		await withPlugin(async (plugin) => {
			const handle = await opened(plugin);
			let firedAt = -1;
			const start = performance.now();
			const timer = new Promise<void>((resolve) => {
				setTimeout(() => {
					firedAt = performance.now() - start;
					resolve();
				}, 20);
			});
			const result = await call<QueryResult | SqlFailure>(plugin, "query", {
				handle,
				sql: recursive(2_000_000, "sum"),
			});
			const queryAt = performance.now() - start;
			await timer;
			expect(result.ok).toBe(true);
			expect(firedAt).toBeGreaterThanOrEqual(0);
			// Before the worker this was equality: the timer ran only when the query returned.
			expect(firedAt).toBeLessThan(queryAt);
		});
	});
});

describe("result bound", () => {
	test("a result at the row cap succeeds and one row over is refused", async () => {
		await withPlugin(async (plugin) => {
			const handle = await opened(plugin);
			const atCap = await call<QueryResult | SqlFailure>(plugin, "query", {
				handle,
				sql: recursive(MAX_QUERY_ROWS, "rows"),
			});
			expect(atCap.ok).toBe(true);
			if (atCap.ok) expect(atCap.rows).toHaveLength(MAX_QUERY_ROWS);

			const refused = await refusal(
				call(plugin, "query", {
					handle,
					sql: recursive(MAX_QUERY_ROWS + 1, "rows"),
				}),
			);
			expect(refused.code).toBe("too-large");
		});
	});

	test("a 200000 row recursive result is refused without being materialised", async () => {
		await withPlugin(async (plugin) => {
			const handle = await opened(plugin);
			const start = performance.now();
			const refused = await refusal(
				call(plugin, "query", { handle, sql: recursive(200_000, "rows") }),
			);
			expect(refused.code).toBe("too-large");
			expect(performance.now() - start).toBeLessThan(2_000);
		});
	});
});
