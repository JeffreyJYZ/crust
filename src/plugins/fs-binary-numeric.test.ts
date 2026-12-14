import { describe, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs";

type Plugin = ReturnType<typeof createFsPlugin>;

async function scratch(): Promise<string> {
	return await realpath(await mkdtemp(join(tmpdir(), "crust-fsbin-")));
}

async function call<T>(plugin: Plugin, name: string, args?: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

describe("fs.writeBinary numeric-key object", () => {
	test("accepts a numeric-key object, the shape JSON.stringify gives a Uint8Array", async () => {
		const dir = await scratch();
		try {
			const file = join(dir, "numeric.bin");
			const numeric = { 0: 65, 1: 66, 2: 67 };
			const result = await call<{ bytes: number }>(createFsPlugin(), "writeBinary", {
				path: file,
				bytes: numeric,
			});
			expect(result.bytes).toBe(3);
			expect(
				Array.from(
					await Bun.file(file)
						.arrayBuffer()
						.then((b) => new Uint8Array(b)),
				),
			).toEqual([65, 66, 67]);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("a numeric-key object with a non-index key is bad-request", async () => {
		const dir = await scratch();
		try {
			const file = join(dir, "badkey.bin");
			const plugin = createFsPlugin();
			await expect(
				call(plugin, "writeBinary", {
					path: file,
					bytes: { 0: 65, foo: 66 } as unknown,
				}),
			).rejects.toMatchObject({ code: "bad-request" });
			await expect(
				call(plugin, "writeBinary", {
					path: file,
					bytes: { "01": 65 } as unknown,
				}),
			).rejects.toMatchObject({ code: "bad-request" });
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("a numeric-key object with an out-of-range value is bad-request", async () => {
		const dir = await scratch();
		try {
			const file = join(dir, "badval.bin");
			const plugin = createFsPlugin();
			await expect(
				call(plugin, "writeBinary", {
					path: file,
					bytes: { 0: 256 } as unknown,
				}),
			).rejects.toMatchObject({ code: "bad-request" });
			await expect(
				call(plugin, "writeBinary", {
					path: file,
					bytes: { 0: -1 } as unknown,
				}),
			).rejects.toMatchObject({ code: "bad-request" });
			await expect(
				call(plugin, "writeBinary", {
					path: file,
					bytes: { 0: 1.5 } as unknown,
				}),
			).rejects.toMatchObject({ code: "bad-request" });
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
