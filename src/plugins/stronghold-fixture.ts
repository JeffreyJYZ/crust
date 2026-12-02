/**
 * The temp-root plumbing `crust:stronghold`'s suites share: one scratch root per test, a typed caller into
 * the command table, and the plugin-at-a-root helper. Split out so the bring-up suite and the entries one
 * name one copy rather than two.
 */

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createStrongholdPlugin } from "@/plugins/stronghold";

export type Plugin = ReturnType<typeof createStrongholdPlugin>;
export type Call = (name: string, args?: unknown) => Promise<any>;

export function caller(plugin: Plugin): Call {
	const table = plugin.commands as unknown as Record<
		string,
		(args?: unknown) => Promise<unknown>
	>;
	return async (name, args) => {
		const handler = table[name];
		if (handler === undefined) throw new Error(`no command ${name}`);
		return await handler(args);
	};
}

export async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-stronghold-"));
}

export function storeAt(root: string): Plugin {
	return createStrongholdPlugin({ root });
}

/** A fresh instance, opened: the only honest witness of what the file actually holds. */
export async function opened(root: string, password = "pw"): Promise<Call> {
	const call = caller(storeAt(root));
	const answer = await call("open", { password });
	if (answer?.ok !== true) throw new Error(`open refused: ${String(answer?.message)}`);
	return call;
}
