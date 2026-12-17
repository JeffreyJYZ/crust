/**
 * Parent-swap regression for `rename`. Both parents are verified before either hook fires; the
 * fake keeps each inode's path, so a swap cannot move an outside source in or an in-scope source
 * out, and every handle is released.
 */

import { describe, expect, test } from "bun:test";
import {
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rename as renamePath,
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
	const base = await realpath(await mkdtemp(join(tmpdir(), "crust-fs-rename-swap-")));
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

async function swap(parent: string, outside: string, backend: FakeBackend): Promise<void> {
	await renamePath(parent, `${parent}.real`);
	await symlink(outside, parent);
	backend.aliasPath(parent, `${parent}.real`);
}

async function exists(path: string): Promise<boolean> {
	return await lstat(path).then(
		() => true,
		() => false,
	);
}

describe("rename with a swapped parent", () => {
	test("source parent swap leaves the outside source in place", async () => {
		const { base, inside, outside, backend, plugin } = await layout({
			rename: async (from) => {
				await swap(from, outside, backend);
			},
		});
		try {
			const parent = join(inside, "parent");
			await mkdir(parent);
			const from = join(parent, "source.md");
			const to = join(inside, "destination.md");
			const secret = join(outside, "source.md");
			await writeFile(from, "inside", "utf8");
			await writeFile(secret, "outside", "utf8");
			await call(plugin, "rename", { from, to });
			expect(await readFile(secret, "utf8")).toBe("outside");
			expect(await readFile(to, "utf8")).toBe("inside");
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("destination parent swap creates nothing outside", async () => {
		const { base, inside, outside, backend, plugin } = await layout({
			rename: async (_from, _fromName, to) => {
				await swap(to, outside, backend);
			},
		});
		try {
			const parent = join(inside, "parent");
			await mkdir(parent);
			const from = join(inside, "source.md");
			const to = join(parent, "destination.md");
			await writeFile(from, "inside", "utf8");
			await call(plugin, "rename", { from, to });
			expect(await exists(join(outside, "destination.md"))).toBe(false);
			expect(await readFile(join(`${parent}.real`, "destination.md"), "utf8")).toBe("inside");
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("controls: an unswapped rename and remove keep their result shapes", async () => {
		const { base, inside, backend, plugin } = await layout();
		try {
			const file = join(inside, "file.md");
			const moved = join(inside, "moved.md");
			await writeFile(file, "data", "utf8");
			expect(await call(plugin, "rename", { from: file, to: moved })).toEqual({
				path: moved,
			});
			expect(await call(plugin, "remove", { path: moved })).toEqual({
				removed: true,
				path: moved,
			});
			expect(await exists(moved)).toBe(false);
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});
});
