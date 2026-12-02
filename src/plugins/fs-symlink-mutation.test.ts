/**
 * `fs.remove` and `fs.rename` must mutate the directory entry the caller named, never the file a
 * final symlink points at. The scope still checks where a link leads: a link out of scope is refused
 * instead of being silently used as a handle on outside data.
 */

import { describe, expect, test } from "bun:test";
import { lstat, mkdir, mkdtemp, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs.ts";

type Plugin = ReturnType<typeof createFsPlugin>;

async function call<T>(plugin: Plugin, name: string, args: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

const isLink = async (path: string): Promise<boolean> => (await lstat(path)).isSymbolicLink();

async function layout() {
	const base = await mkdtemp(join(tmpdir(), "crust-fs-links-"));
	const inside = join(base, "inside");
	const outside = join(base, "outside");
	await mkdir(inside);
	await mkdir(outside);
	return {
		base,
		inside,
		outside,
		plugin: createFsPlugin({ allow: [inside], root: base }),
	};
}

describe("fs.remove on a symlink", () => {
	test("removes the link and leaves its in-scope target alone", async () => {
		const { base, inside, plugin } = await layout();
		try {
			const target = join(inside, "target.md");
			const link = join(inside, "alias.md");
			await writeFile(target, "keep", "utf8");
			await symlink(target, link);

			await call(plugin, "remove", { path: link });

			expect(await Bun.file(target).text()).toBe("keep");
			await expect(lstat(link)).rejects.toMatchObject({ code: "ENOENT" });
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("a recursive remove of a symlink does not recurse into its target", async () => {
		const { base, inside, plugin } = await layout();
		try {
			const target = join(inside, "folder");
			const link = join(inside, "folder-link");
			await mkdir(target);
			await writeFile(join(target, "keep.md"), "keep", "utf8");
			await symlink(target, link);

			await call(plugin, "remove", { path: link, recursive: true });

			expect(await Bun.file(join(target, "keep.md")).text()).toBe("keep");
			await expect(lstat(link)).rejects.toMatchObject({ code: "ENOENT" });
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("a link to an out-of-scope target is refused, and neither side is touched", async () => {
		const { base, inside, outside, plugin } = await layout();
		try {
			const target = join(outside, "secret.md");
			const link = join(inside, "leak.md");
			await writeFile(target, "secret", "utf8");
			await symlink(target, link);

			await expect(call(plugin, "remove", { path: link })).rejects.toMatchObject({
				code: "outside-scope",
			});
			expect(await Bun.file(target).text()).toBe("secret");
			expect(await isLink(link)).toBe(true);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("a dangling link is removed as an entry", async () => {
		const { base, inside, plugin } = await layout();
		try {
			const link = join(inside, "dangling.md");
			await symlink(join(inside, "not-made-yet.md"), link);

			await call(plugin, "remove", { path: link });

			await expect(lstat(link)).rejects.toMatchObject({ code: "ENOENT" });
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});
});

describe("fs.rename on a symlink", () => {
	test("renames the link itself, leaving its in-scope target where it is", async () => {
		const { base, inside, plugin } = await layout();
		try {
			const target = join(inside, "target.md");
			const link = join(inside, "alias.md");
			const moved = join(inside, "moved.md");
			await writeFile(target, "keep", "utf8");
			await symlink(target, link);

			await call(plugin, "rename", { from: link, to: moved });

			expect(await Bun.file(target).text()).toBe("keep");
			await expect(lstat(link)).rejects.toMatchObject({ code: "ENOENT" });
			expect(await isLink(moved)).toBe(true);
			expect(await readlink(moved)).toBe(target);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("a symlinked destination is replaced, not written through", async () => {
		const { base, inside, plugin } = await layout();
		try {
			const from = join(inside, "new.md");
			const oldTarget = join(inside, "old.md");
			const destination = join(inside, "alias.md");
			await writeFile(from, "new", "utf8");
			await writeFile(oldTarget, "old", "utf8");
			await symlink(oldTarget, destination);

			await call(plugin, "rename", { from, to: destination });

			expect(await isLink(destination)).toBe(false);
			expect(await Bun.file(destination).text()).toBe("new");
			expect(await Bun.file(oldTarget).text()).toBe("old");
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("a destination linking outside the scope is refused before the move", async () => {
		const { base, inside, outside, plugin } = await layout();
		try {
			const from = join(inside, "new.md");
			const destination = join(inside, "leak.md");
			await writeFile(from, "new", "utf8");
			await symlink(join(outside, "secret.md"), destination);

			await expect(call(plugin, "rename", { from, to: destination })).rejects.toMatchObject({
				code: "outside-scope",
			});
			expect(await Bun.file(from).text()).toBe("new");
			expect(await isLink(destination)).toBe(true);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});
});
