/**
 * The temp-root plumbing `crust:database`'s suites share: one scratch root per test, removed afterwards,
 * a typed `call` into the command table, and the open-then-return-handle helper both suites start with.
 * Split out so the round-trip suite and the error suite name one copy rather than two.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createDatabasePlugin, type OpenResult, type SqlFailure } from "@/plugins/database";

export type Plugin = ReturnType<typeof createDatabasePlugin>;

export const scratch = async (): Promise<string> =>
	await mkdtemp(join(tmpdir(), "crust-database-"));

export async function call<T>(plugin: Plugin, name: string, args?: unknown): Promise<T> {
	const table = plugin.commands as unknown as Record<string, (input?: unknown) => unknown>;
	const handler = table[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

/** A plugin over a fresh scratch root, plus its cleanup. */
export async function withPlugin(
	run: (plugin: Plugin, root: string) => Promise<void>,
): Promise<void> {
	const root = await scratch();
	try {
		await run(createDatabasePlugin({ root }), root);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

/** Open a handle and return it; fails the test rather than the caller if the open refused. */
export async function opened(plugin: Plugin, name = "notes"): Promise<string> {
	const result = await call<OpenResult | SqlFailure>(plugin, "open", {
		name,
	});
	if (result.ok !== true) throw new Error(`open refused: ${result.message}`);
	return result.handle;
}
