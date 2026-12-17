/**
 * Parent-swap regression for `remove`. The hook fires after the parent has been verified and
 * before the mutating syscall. The fake keeps the inode's path, so the outside tree must be
 * untouched and the delete must land in the directory that was approved.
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
	const base = await realpath(await mkdtemp(join(tmpdir(), "crust-fs-remove-swap-")));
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

describe("remove with a parent swapped after the verified walk", () => {
	test("file leaf leaves the outside victim alone", async () => {
		const { base, inside, outside, backend, plugin } = await layout({
			unlink: async (parent) => {
				await swap(parent, outside, backend);
			},
		});
		try {
			const parent = join(inside, "parent");
			await mkdir(parent);
			const victim = join(parent, "victim.md");
			const secret = join(outside, "victim.md");
			await writeFile(victim, "inside", "utf8");
			await writeFile(secret, "outside", "utf8");
			expect(await call(plugin, "remove", { path: victim })).toEqual({
				removed: true,
				path: victim,
			});
			expect(await readFile(secret, "utf8")).toBe("outside");
			expect(await exists(join(`${parent}.real`, "victim.md"))).toBe(false);
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("recursive directory leaves the outside directory and its file alone", async () => {
		let target = "";
		const { base, inside, outside, backend, plugin } = await layout({
			unlink: async () => {
				if (target !== "") {
					const swapNow = target;
					target = "";
					await swap(swapNow, outside, backend);
				}
			},
		});
		try {
			const parent = join(inside, "parent");
			target = parent;
			await mkdir(parent);
			const dir = join(parent, "subdir");
			await mkdir(dir);
			await writeFile(join(dir, "child.md"), "in", "utf8");
			const outsideDir = join(outside, "subdir");
			await mkdir(outsideDir);
			await writeFile(join(outsideDir, "child.md"), "out", "utf8");
			await call(plugin, "remove", { path: dir, recursive: true });
			expect(await readFile(join(outsideDir, "child.md"), "utf8")).toBe("out");
			expect(await exists(join(`${parent}.real`, "subdir"))).toBe(false);
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("a parent that became a real symlink is refused before any delete", async () => {
		let fired = false;
		const { base, inside, outside, backend, plugin } = await layout({
			openDir: async (parent, name) => {
				if (name === "parent" && !fired) {
					fired = true;
					await renamePath(join(parent, name), join(parent, "parent.real"));
					await symlink(outside, join(parent, name));
				}
			},
		});
		try {
			const parent = join(inside, "parent");
			await mkdir(parent);
			const secret = join(outside, "victim.md");
			await writeFile(secret, "outside", "utf8");
			const answer = await call(plugin, "remove", {
				path: join(parent, "victim.md"),
			}).catch((failure: { code?: string }) => failure);
			expect(answer).toMatchObject({ code: "outside-scope" });
			expect(await readFile(secret, "utf8")).toBe("outside");
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});
});
