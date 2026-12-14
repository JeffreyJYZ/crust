/**
 * `fs.list` names a directory's entries, and a name reached through a symlink can resolve somewhere
 * else entirely. Every entry is canonicalised and checked against the scope, so a listing never
 * publishes the size or path of a file the caller may not see.
 */

import { afterEach, describe, expect, test } from "bun:test";
import {
	mkdir,
	mkdtemp,
	realpath,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs";

type Plugin = ReturnType<typeof createFsPlugin>;

interface Entry {
	name: string;
	path?: string;
	directory: boolean;
	size?: number;
	blocked?: boolean;
}

const roots: string[] = [];

async function scratch(): Promise<{
	root: string;
	inside: string;
	outside: string;
}> {
	const root = await realpath(
		await mkdtemp(join(tmpdir(), "crust-fs-list-")),
	);
	roots.push(root);
	const inside = join(root, "scope");
	const outside = join(root, "outside");
	await mkdir(inside, { recursive: true });
	await mkdir(outside, { recursive: true });
	return { root, inside, outside };
}

async function list(plugin: Plugin, path: string): Promise<Entry[]> {
	const handler = (
		plugin.commands as Record<string, (input: unknown) => Promise<unknown>>
	).list;
	if (handler === undefined) throw new Error("no list command");
	return ((await handler({ path })) as { entries: Entry[] }).entries;
}

afterEach(async () => {
	for (const root of roots.splice(0))
		await rm(root, { recursive: true, force: true });
});

describe("fs.list and the scope", () => {
	test("a path that folds lexically onto an out-of-scope link reports no outside size", async () => {
		const { root, inside, outside } = await scratch();
		await mkdir(join(inside, "deep/foo"), { recursive: true });
		await mkdir(join(inside, "deep/inner"), { recursive: true });
		await writeFile(join(inside, "deep/inner/note.txt"), "hi");
		await writeFile(join(outside, "note.txt"), Buffer.alloc(9999, 1));
		// To the OS `link/..` is `deep`, so the argument resolves to the in-scope `deep/inner`
		// and passes the check; a lexical fold names `scope/xlink`, which points outside.
		await symlink(join(inside, "deep/foo"), join(inside, "link"));
		await symlink(join(inside, "deep/inner"), join(inside, "deep/xlink"));
		await symlink(outside, join(inside, "xlink"));
		const plugin = createFsPlugin({
			allow: [inside],
			root: join(root, "state"),
		});
		expect(await list(plugin, `${inside}/link/../xlink`)).toEqual([
			{
				name: "note.txt",
				path: join(inside, "deep/inner/note.txt"),
				directory: false,
				size: 2,
			},
		]);
	});

	test("listing a directory symlink that leaves the scope is refused", async () => {
		const { root, inside, outside } = await scratch();
		await symlink(outside, join(inside, "outlink"));
		const plugin = createFsPlugin({
			allow: [inside],
			root: join(root, "state"),
		});
		await expect(
			list(plugin, join(inside, "outlink")),
		).rejects.toMatchObject({
			code: "outside-scope",
		});
	});

	test("a normal in-scope directory still reports paths and sizes", async () => {
		const { root, inside } = await scratch();
		await writeFile(join(inside, "a.md"), "hi");
		await mkdir(join(inside, "folder"));
		const plugin = createFsPlugin({
			allow: [inside],
			root: join(root, "state"),
		});
		expect(await list(plugin, inside)).toEqual([
			{
				name: "a.md",
				path: join(inside, "a.md"),
				directory: false,
				size: 2,
			},
			{
				name: "folder",
				path: join(inside, "folder"),
				directory: true,
				size: 0,
			},
		]);
	});

	test("a symlink to a single out-of-scope file is blocked with no size and no path", async () => {
		const { root, inside, outside } = await scratch();
		await writeFile(join(outside, "secret.dat"), "x".repeat(12345));
		await symlink(join(outside, "secret.dat"), join(inside, "leak.dat"));
		const plugin = createFsPlugin({
			allow: [inside],
			root: join(root, "state"),
		});
		expect(await list(plugin, inside)).toEqual([
			{ name: "leak.dat", directory: false, blocked: true },
		]);
	});
});
