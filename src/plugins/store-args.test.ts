/**
 * `crust:store`'s argument reading: a missing payload or key is the caller's error, answered
 * `bad-request` naming the key with the bridge's own HTTP 400, never a TypeError that the bridge
 * would report as a handler error. The no-argument commands and the normal calls still work.
 */

import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CrustError } from "@/bridge/errors";
import { createStorePlugin } from "@/plugins/store";

type Plugin = ReturnType<typeof createStorePlugin>;

async function call(plugin: Plugin, name: string, args?: unknown): Promise<unknown> {
	const table = plugin.commands as unknown as Record<string, (input?: unknown) => unknown>;
	const handler = table[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return await Promise.resolve(handler(args));
}

async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-store-args-"));
}

/** The error a call refuses with, so code, message and the bridge status are all assertable. */
async function refusal(run: Promise<unknown>): Promise<CrustError> {
	const error = await run.then(
		() => undefined,
		(caught: unknown) => caught,
	);
	expect(error).toBeInstanceOf(CrustError);
	return error as CrustError;
}

describe("store malformed arguments", () => {
	for (const command of ["get", "set", "delete"] as const) {
		test(`${command} with no payload or no key is bad-request naming key`, async () => {
			const root = await scratch();
			try {
				const plugin = createStorePlugin({ root });
				for (const args of [{}, undefined]) {
					const error = await refusal(call(plugin, command, args));
					expect(error.code).toBe("bad-request");
					expect(error.message).toContain('"key"');
					// `status` is the field the bridge's HTTP writer reads for the response code.
					expect(error.status).toBe(400);
				}
				// Refused before any scope work, so nothing reached the disk.
				expect(await readdir(root)).toEqual([]);
			} finally {
				await rm(root, { recursive: true, force: true });
			}
		});
	}

	test("the no-argument commands still answer with nothing passed", async () => {
		const root = await scratch();
		try {
			const plugin = createStorePlugin({ root });
			for (const command of ["keys", "clear", "save"] as const) {
				expect(await call(plugin, command, undefined)).toMatchObject({ ok: true });
			}
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("the normal keyed calls still work", async () => {
		const root = await scratch();
		try {
			const plugin = createStorePlugin({ root });
			await call(plugin, "set", { key: "k", value: 1 });
			expect(await call(plugin, "get", { key: "k" })).toMatchObject({ value: 1 });
			expect(await call(plugin, "delete", { key: "k" })).toMatchObject({ existed: true });
			expect(await call(plugin, "keys", {})).toMatchObject({ keys: [] });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
