import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs";

type Plugin = ReturnType<typeof createFsPlugin>;

const BYTES = new Uint8Array([0, 1, 2, 0xff, 0xfe, 0x80, 0x41]);

async function scratch(): Promise<string> {
	return await realpath(await mkdtemp(join(tmpdir(), "crust-fsbin-")));
}

async function call<T>(plugin: Plugin, name: string, args?: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

describe("fs.readBinary", () => {
	test("returns exact bytes, including non-UTF8 octets", async () => {
		const dir = await scratch();
		try {
			const file = join(dir, "pic.bin");
			await writeFile(file, BYTES);
			const got = await call<Uint8Array>(createFsPlugin(), "readBinary", {
				path: file,
			});
			expect(got).toBeInstanceOf(Uint8Array);
			expect(Array.from(got)).toEqual(Array.from(BYTES));
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("a missing path is not-found", async () => {
		const dir = await scratch();
		try {
			await expect(
				call(createFsPlugin(), "readBinary", {
					path: join(dir, "gone.bin"),
				}),
			).rejects.toMatchObject({ code: "not-found" });
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("fs binary + mkdir share the one scope rule", () => {
	test("readBinary, writeBinary and mkdir all refuse a path outside scope", async () => {
		const root = await scratch();
		try {
			const inside = join(root, "inside");
			const outside = join(root, "outside");
			await mkdir(inside, { recursive: true });
			await mkdir(outside, { recursive: true });
			await writeFile(join(outside, "secret.bin"), BYTES);
			const plugin = createFsPlugin({ allow: [inside], root });

			await expect(
				call(plugin, "readBinary", {
					path: join(outside, "secret.bin"),
				}),
			).rejects.toMatchObject({ code: "outside-scope" });
			await expect(
				call(plugin, "writeBinary", {
					path: join(outside, "new.bin"),
					bytes: BYTES,
				}),
			).rejects.toMatchObject({ code: "outside-scope" });
			await expect(
				call(plugin, "mkdir", { path: join(outside, "newdir") }),
			).rejects.toMatchObject({
				code: "outside-scope",
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
