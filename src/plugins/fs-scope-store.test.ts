/**
 * Lane C: the store is protected by identity and ancestry, not by one cached path string.
 *
 * `scope.json` sits in the app's data directory, which a page may legitimately address, so the guard
 * has to hold when the page acts on the directory around it: removing it, renaming it, and then
 * addressing the store under its new name. `dev`/`ino` follow the file through the rename, so each
 * case here is refused for the same reason the direct path is.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs";
import { createFsScope, SCOPE_FILE } from "@/plugins/fs-scope";
import { SCOPE_TMP } from "@/plugins/fs-scope-store";

type Plugin = ReturnType<typeof createFsPlugin>;

const roots: string[] = [];

async function scratch(): Promise<string> {
	const root = await realpath(await mkdtemp(join(tmpdir(), "crust-store-")));
	roots.push(root);
	return root;
}

/**
 * The ordinary app shape: the data root that holds the store sits inside a directory the app allows,
 * so a page can address both the data root and the store. A host grant is already persisted.
 */
async function shape() {
	const root = await scratch();
	const data = join(root, "data");
	const elsewhere = await scratch();
	const outside = join(elsewhere, "elsewhere");
	await mkdir(data, { recursive: true });
	await mkdir(outside, { recursive: true });
	await writeFile(join(data, "kept.md"), "kept", "utf8");
	await writeFile(join(outside, "secret.md"), "secret", "utf8");
	await createFsScope({ allow: [], root: data }).allow({ path: data });
	const plugin = createFsPlugin({ allow: [root], root: data });
	return { root, data, outside, plugin };
}

async function call<T>(plugin: Plugin, name: string, args?: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

const exists = (path: string) =>
	stat(path).then(
		() => true,
		() => false,
	);

afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe("the store survives an attack on its directory", () => {
	test("a store that does not exist yet is protected anyway", async () => {
		const root = await scratch();
		const data = join(root, "data");
		await mkdir(data, { recursive: true });
		const plugin = createFsPlugin({ allow: [root], root: data });
		await expect(
			call(plugin, "writeTextFile", { path: join(data, SCOPE_FILE), contents: "[]" }),
		).rejects.toMatchObject({ code: "outside-scope" });
		await expect(call(plugin, "mkdir", { path: join(data, SCOPE_FILE) })).rejects.toMatchObject(
			{
				code: "outside-scope",
			},
		);
		expect(await exists(join(data, SCOPE_FILE))).toBe(false);
		await rm(root, { recursive: true, force: true });
	});

	test("removing the data directory is refused and the store stays", async () => {
		const { root, data, plugin } = await shape();
		await expect(call(plugin, "remove", { path: data, recursive: true })).rejects.toMatchObject(
			{ code: "outside-scope" },
		);
		expect(await exists(join(data, SCOPE_FILE))).toBe(true);
		await rm(root, { recursive: true, force: true });
	});

	test("renaming the data directory is refused", async () => {
		const { root, data, plugin } = await shape();
		const moved = join(root, "moved");
		await expect(call(plugin, "rename", { from: data, to: moved })).rejects.toMatchObject({
			code: "outside-scope",
		});
		expect(await exists(join(data, SCOPE_FILE))).toBe(true);
		expect(await exists(join(moved, SCOPE_FILE))).toBe(false);
		await rm(root, { recursive: true, force: true });
	});

	test("mkdir is refused on the store's directory and works below it", async () => {
		const { root, data, plugin } = await shape();
		await expect(call(plugin, "mkdir", { path: data })).rejects.toMatchObject({
			code: "outside-scope",
		});
		const nested = join(data, "nested");
		await call(plugin, "mkdir", { path: nested });
		expect((await stat(nested)).isDirectory()).toBe(true);
		await rm(root, { recursive: true, force: true });
	});

	test("after a forced rename, the store is refused by identity at its new path", async () => {
		const { root, data, outside, plugin } = await shape();
		// Any first use records the store's identity, as a launch does; then the rename is done
		// outside the plugin, the way a stale path or another process would.
		await call(plugin, "scopeList");
		const moved = join(root, "moved");
		await rename(data, moved);
		const store = join(moved, SCOPE_FILE);
		for (const [command, args] of [
			["readTextFile", { path: store }],
			["writeTextFile", { path: store, contents: JSON.stringify([outside]) }],
			["remove", { path: store }],
			["mkdir", { path: store }],
		] as const) {
			await expect(call(plugin, command, args)).rejects.toMatchObject({
				code: "outside-scope",
			});
		}
		// The grant list is untouched, and moving the store back is refused as an ancestry hit.
		expect(JSON.parse(await readFile(store, "utf8"))).toEqual([data]);
		await expect(call(plugin, "rename", { from: moved, to: data })).rejects.toMatchObject({
			code: "outside-scope",
		});
		await rm(root, { recursive: true, force: true });
	});

	test("listing the data directory works and does not report the private temp file", async () => {
		const { root, data, outside, plugin } = await shape();
		// A real store write creates the private directory the temp file lives in.
		await createFsScope({ allow: [], root: data }).allow({ path: outside });
		const leftover = join(data, SCOPE_TMP, "leftover.tmp");
		await writeFile(leftover, JSON.stringify([outside]), { mode: 0o600 });

		const { entries } = await call<{ entries: Array<Record<string, unknown>> }>(
			plugin,
			"list",
			{
				path: data,
			},
		);
		const byName = new Map(entries.map((entry) => [entry.name as string, entry]));
		expect(byName.get("kept.md")).toMatchObject({ name: "kept.md", directory: false, size: 4 });
		for (const name of [SCOPE_FILE, SCOPE_TMP]) {
			expect(byName.get(name)).toEqual({ name, directory: false, blocked: true });
		}
		await expect(call(plugin, "readTextFile", { path: leftover })).rejects.toMatchObject({
			code: "outside-scope",
		});
		await rm(root, { recursive: true, force: true });
	});
});

describe("a write replaces the file rather than its prefix", () => {
	test("a shorter text write leaves no tail", async () => {
		const { root, data, plugin } = await shape();
		const file = join(data, "sized.md");
		await call(plugin, "writeTextFile", { path: file, contents: "A".repeat(300) });
		await call(plugin, "writeTextFile", { path: file, contents: "B".repeat(95) });
		expect(await readFile(file, "utf8")).toBe("B".repeat(95));
		await rm(root, { recursive: true, force: true });
	});

	test("a shorter binary write leaves no tail", async () => {
		const { root, data, plugin } = await shape();
		const file = join(data, "sized.bin");
		await call(plugin, "writeBinary", { path: file, bytes: new Uint8Array(300).fill(65) });
		await call(plugin, "writeBinary", { path: file, bytes: new Uint8Array(95).fill(66) });
		expect((await stat(file)).size).toBe(95);
		await rm(root, { recursive: true, force: true });
	});

	test("the normal case still works: write, read, rename and remove in the data directory", async () => {
		const { root, data, plugin } = await shape();
		const file = join(data, "normal.md");
		await call(plugin, "writeTextFile", { path: file, contents: "hello" });
		expect(await call(plugin, "readTextFile", { path: file })).toBe("hello");
		await call(plugin, "rename", { from: file, to: join(data, "renamed.md") });
		await call(plugin, "remove", { path: join(data, "renamed.md") });
		expect(await exists(join(data, "renamed.md"))).toBe(false);
		// A new sibling of the store is ordinary app data, not an attack on the directory.
		const fresh = join(data, "fresh.md");
		await call(plugin, "writeTextFile", { path: fresh, contents: "fresh" });
		expect(await call(plugin, "readTextFile", { path: fresh })).toBe("fresh");
		await rm(root, { recursive: true, force: true });
	});
});
