/**
 * Parent-swap regression for writes. The hook fires after the verified parent walk and before the
 * leaf open, the point where the old path-based code re-resolved the parent string. The fake binds
 * each handle to the directory it opened, so a successful command must leave the outside file
 * untouched; a path-based command would have truncated or created it there.
 */

import { describe, expect, test } from "bun:test";
import {
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rename,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs.ts";
import { createFakeBackend, type FakeBackend } from "@/plugins/fs-mutate-fake.ts";

type Plugin = ReturnType<typeof createFsPlugin>;

async function call<T>(plugin: Plugin, name: string, args: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

async function layout(hooks: Parameters<typeof createFakeBackend>[0] = {}) {
	const base = await realpath(await mkdtemp(join(tmpdir(), "crust-fs-write-swap-")));
	const inside = join(base, "inside");
	const outside = join(base, "outside");
	await mkdir(inside);
	await mkdir(outside);
	const backend = createFakeBackend(hooks);
	return {
		base,
		inside,
		outside,
		backend,
		plugin: createFsPlugin({ allow: [inside], root: join(base, "state") }, backend),
	};
}

/** Swap the named parent for a symlink at the same path, keeping the original under `.real`. */
async function swap(parent: string, outside: string, backend: FakeBackend): Promise<void> {
	await rename(parent, `${parent}.real`);
	await symlink(outside, parent);
	backend.aliasPath(parent, `${parent}.real`);
}

async function exists(path: string): Promise<boolean> {
	return await lstat(path).then(
		() => true,
		() => false,
	);
}

describe("write with a parent swapped after the verified walk", () => {
	test("existing text file: outside file keeps its bytes and the write stays in scope", async () => {
		let hooked: string | undefined;
		const { base, inside, outside, backend, plugin } = await layout({
			openFile: async (parent) => {
				if (hooked === undefined) {
					hooked = parent;
					await swap(parent, outside, backend);
				}
			},
		});
		try {
			const parent = join(inside, "parent");
			await mkdir(parent);
			const file = join(parent, "note.md");
			const secret = join(outside, "note.md");
			await writeFile(file, "original", "utf8");
			await writeFile(secret, "SECRET", "utf8");
			const answer = await call<{ bytes: number }>(plugin, "writeTextFile", {
				path: file,
				contents: "NEW",
			});
			expect(hooked).toBe(parent);
			expect(answer).toEqual({ bytes: 3 });
			expect(await readFile(secret, "utf8")).toBe("SECRET");
			expect(await readFile(join(`${parent}.real`, "note.md"), "utf8")).toBe("NEW");
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("existing binary file: outside bytes survive the swap", async () => {
		const { base, inside, outside, backend, plugin } = await layout({
			openFile: async (parent) => {
				await swap(parent, outside, backend);
			},
		});
		try {
			const parent = join(inside, "parent");
			await mkdir(parent);
			const file = join(parent, "note.bin");
			const secret = join(outside, "note.bin");
			await writeFile(file, Buffer.from([9, 9, 9]));
			await writeFile(secret, Buffer.from([1, 2, 3]));
			const answer = await call<{ bytes: number }>(plugin, "writeBinary", {
				path: file,
				bytes: new Uint8Array([7, 8]),
			});
			expect(answer).toEqual({ bytes: 2 });
			expect(await readFile(secret)).toEqual(Buffer.from([1, 2, 3]));
			expect(await readFile(join(`${parent}.real`, "note.bin"))).toEqual(Buffer.from([7, 8]));
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("missing text and binary targets: nothing is created outside", async () => {
		for (const command of ["writeTextFile", "writeBinary"] as const) {
			const { base, inside, outside, backend, plugin } = await layout({
				openFile: async (parent) => {
					await swap(parent, outside, backend);
				},
			});
			try {
				const file = join(inside, "fresh.txt");
				const args =
					command === "writeTextFile"
						? { path: file, contents: "FRESH" }
						: { path: file, bytes: new Uint8Array([4, 5]) };
				const answer = await call<{ bytes: number }>(plugin, command, args);
				expect(answer.bytes).toBeGreaterThan(0);
				expect(await exists(join(outside, "fresh.txt"))).toBe(false);
				expect(await exists(join(`${inside}.real`, "fresh.txt"))).toBe(true);
				expect(backend.openHandles()).toBe(0);
			} finally {
				await rm(base, { recursive: true, force: true });
			}
		}
	});

	test("a parent that becomes a real symlink is refused with no outside write", async () => {
		const { base, inside, outside, backend, plugin } = await layout({
			openDir: async (parent, name) => {
				if (name === "parent") {
					await rename(join(parent, name), join(parent, "parent.real"));
					await symlink(outside, join(parent, name));
				}
			},
		});
		try {
			const parent = join(inside, "parent");
			await mkdir(parent);
			const file = join(parent, "note.md");
			await writeFile(join(outside, "note.md"), "SECRET", "utf8");
			const answer = await call(plugin, "writeTextFile", {
				path: file,
				contents: "NEW",
			}).catch((failure: { code?: string }) => failure);
			expect(answer).toMatchObject({ code: "outside-scope" });
			expect(await readFile(join(outside, "note.md"), "utf8")).toBe("SECRET");
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});
});
