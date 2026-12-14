/**
 * `crust:database`'s argument reading: a missing or non-string `sql`/`handle` is the caller's
 * mistake, refused as `bad-request` with the bridge's own HTTP 400 before the engine is touched,
 * while a SQL mistake or engine failure still answers the typed `SqlFailure` value. The full typed
 * contract stays in `database-errors.test.ts`.
 */

import { describe, expect, test } from "bun:test";

import { CrustError } from "@/bridge/errors";
import { type CloseResult, type SqlFailure } from "@/plugins/database";
import { call, opened, withPlugin } from "./database-fixture.ts";

/** The error a call refuses with, so code, message and the bridge status are all assertable. */
async function refusal(run: Promise<unknown>): Promise<CrustError> {
	const error = await run.then(
		() => undefined,
		(caught: unknown) => caught,
	);
	expect(error).toBeInstanceOf(CrustError);
	return error as CrustError;
}

/** `bad-request` naming one field, with the status the bridge's HTTP writer reads. */
function named(error: CrustError, field: string): void {
	expect(error.code).toBe("bad-request");
	expect(error.message).toContain(`"${field}"`);
	expect(error.status).toBe(400);
}

describe("database malformed arguments", () => {
	test("open with no payload is bad-request naming name", async () => {
		await withPlugin(async (plugin) => {
			for (const args of [{}, undefined, 7]) {
				named(await refusal(call(plugin, "open", args)), "name");
			}
		});
	});

	test("close with no payload is bad-request naming handle", async () => {
		await withPlugin(async (plugin) => {
			for (const args of [{}, undefined, { handle: 7 }]) {
				named(await refusal(call(plugin, "close", args)), "handle");
			}
		});
	});

	for (const command of ["exec", "query", "get"] as const) {
		test(`${command} with no payload or no sql is bad-request naming sql`, async () => {
			await withPlugin(async (plugin) => {
				for (const args of [{}, undefined, { sql: 7 }]) {
					named(await refusal(call(plugin, command, args)), "sql");
				}
			});
		});

		test(`${command} with a sql but no handle is bad-request naming handle`, async () => {
			await withPlugin(async (plugin) => {
				for (const handle of [undefined, 7]) {
					const args = { sql: "SELECT 1", handle };
					named(await refusal(call(plugin, command, args)), "handle");
				}
			});
		});

		test(`${command} still answers the typed value for a real SQL failure`, async () => {
			await withPlugin(async (plugin) => {
				const handle = await opened(plugin);
				expect(
					await call<SqlFailure>(plugin, command, {
						handle,
						sql: "SELECT * FROM no_such_table",
					}),
				).toMatchObject({
					ok: false,
					code: "sql-error",
					message: expect.stringContaining("no_such_table"),
				});
			});
		});
	}

	test("a real handle still opens and closes", async () => {
		await withPlugin(async (plugin) => {
			const handle = await opened(plugin);
			expect(await call<CloseResult>(plugin, "close", { handle })).toEqual({
				ok: true,
				handle,
			});
		});
	});
});
