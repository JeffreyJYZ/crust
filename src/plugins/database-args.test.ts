/**
 * `crust:database`'s argument reading: an absent payload is a missing field, refused by name as
 * `bad-request` with the bridge's own HTTP 400, never a TypeError from destructuring. A real handle
 * still opens and closes. The typed SQL refusals stay in `database-errors.test.ts`.
 */

import { describe, expect, test } from "bun:test";

import { CrustError } from "@/bridge/errors";
import { type CloseResult } from "@/plugins/database";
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

describe("database malformed arguments", () => {
	test("open with no payload is bad-request naming name", async () => {
		await withPlugin(async (plugin) => {
			for (const args of [{}, undefined]) {
				const error = await refusal(call(plugin, "open", args));
				expect(error.code).toBe("bad-request");
				expect(error.message).toContain('"name"');
				// `status` is the field the bridge's HTTP writer reads for the response code.
				expect(error.status).toBe(400);
			}
		});
	});

	test("close with no payload is bad-request naming handle", async () => {
		await withPlugin(async (plugin) => {
			for (const args of [{}, undefined]) {
				const error = await refusal(call(plugin, "close", args));
				expect(error.code).toBe("bad-request");
				expect(error.message).toContain('"handle"');
				expect(error.status).toBe(400);
			}
		});
	});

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
