/**
 * `crust:store` named stores whose names differ only by case. On a case-insensitive volume
 * `store.alpha.json` and `store.Alpha.json` are one inode, so the second name is refused; on a
 * case-sensitive volume they stay two stores. Which test runs is probed, never assumed from the
 * platform, and the one this host cannot provide prints why it was skipped.
 */

import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	createStorePlugin,
	isCaseInsensitive,
	NAMED_STORE_PREFIX,
	NAMED_STORE_SUFFIX,
	type StoreGetResult,
	type StoreSetResult,
} from "@/plugins/store";

async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-store-case-"));
}

async function call<T>(plugin: ReturnType<typeof createStorePlugin>, name: string, args?: unknown) {
	const table = plugin.commands as unknown as Record<string, (input?: unknown) => unknown>;
	const handler = table[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

/** The error a call must reject with, so a silent success fails the test instead of the cast. */
async function refusal(run: Promise<unknown>): Promise<Error & { code?: string }> {
	try {
		await run;
	} catch (error) {
		return error as Error & { code?: string };
	}
	throw new Error("expected the call to be refused");
}

describe("store names differing by case", () => {
	test("on a case-insensitive volume the second name is refused, naming both", async () => {
		const root = await scratch();
		try {
			if (!(await isCaseInsensitive(root))) {
				console.log("skip: this host volume is case-sensitive");
				return;
			}
			const one = createStorePlugin({ root });
			// A read-only first use claims the name in this instance even before a file exists.
			await call(one, "get", { name: "alpha", key: "k" });
			const fromMemory = await refusal(
				call(one, "set", { name: "Alpha", key: "k", value: 2 }),
			);
			expect(fromMemory.code).toBe("bad-request");
			expect(fromMemory.message).toContain('"Alpha"');
			expect(fromMemory.message).toContain('"alpha"');

			await call<StoreSetResult>(one, "set", { name: "alpha", key: "k", value: 1 });
			// A second instance knows nothing in memory, so the file on disk must refuse it.
			const two = createStorePlugin({ root });
			const fromDisk = await refusal(call(two, "set", { name: "Alpha", key: "k", value: 2 }));
			expect(fromDisk.code).toBe("bad-request");
			expect(fromDisk.message).toContain('"Alpha"');
			expect(fromDisk.message).toContain('"alpha"');
			expect(
				await call<StoreGetResult>(two, "get", { name: "alpha", key: "k" }),
			).toMatchObject({
				value: 1,
			});
			expect(await readdir(root)).toEqual([
				`${NAMED_STORE_PREFIX}alpha${NAMED_STORE_SUFFIX}`,
			]);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("on a case-sensitive volume they are two stores", async () => {
		const root = await scratch();
		try {
			if (await isCaseInsensitive(root)) {
				console.log(
					"skip: this host volume is case-insensitive and cannot provide a case-sensitive one",
				);
				return;
			}
			const plugin = createStorePlugin({ root });
			await call<StoreSetResult>(plugin, "set", { name: "alpha", key: "k", value: 1 });
			await call<StoreSetResult>(plugin, "set", { name: "Alpha", key: "k", value: 2 });
			expect(
				await call<StoreGetResult>(plugin, "get", { name: "alpha", key: "k" }),
			).toMatchObject({ value: 1 });
			expect(
				await call<StoreGetResult>(plugin, "get", { name: "Alpha", key: "k" }),
			).toMatchObject({ value: 2 });
			expect((await readdir(root)).sort()).toEqual([
				`${NAMED_STORE_PREFIX}Alpha${NAMED_STORE_SUFFIX}`,
				`${NAMED_STORE_PREFIX}alpha${NAMED_STORE_SUFFIX}`,
			]);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
