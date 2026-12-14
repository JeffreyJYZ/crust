/**
 * The path a scope approves must be the entry the command then uses. These tests force the swap
 * deterministically instead of racing a writer: a hook on the filesystem call that sits between
 * the check and the use replaces the approved path with a symlink to an outside file, so a command
 * that follows the string describes or creates something the scope never allowed.
 */

import { afterEach, describe, expect, mock, test } from "bun:test";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const original = { ...fs };

// Two one-shot hooks, armed per test and cleared afterwards. `statSwap` fires on the scope
// check's own canonicalisation of a stat target, so the check approves the file and only the
// next use sees the link. `mkdirSwap` fires on the first stat of the parent a mkdir approved.
// `parentOpenSwap` fires inside the open itself, after every check, to prove the descriptor's
// identity is what refuses a late parent swap.
let statSwap: { target: string; secret: string; calls: number } | undefined;
let mkdirSwap: { parent: string; outside: string } | undefined;
let parentOpenSwap: { target: string; parent: string; outside: string } | undefined;

mock.module("node:fs/promises", () => ({
	...original,
	realpath: async (path: string) => {
		const answer = await original.realpath(path);
		if (statSwap !== undefined && path === statSwap.target) {
			statSwap.calls++;
			if (statSwap.calls === 2) {
				await original.rename(statSwap.target, `${statSwap.target}.real`);
				await original.symlink(statSwap.secret, statSwap.target);
			}
		}
		return answer;
	},
	stat: async (path: string) => {
		const answer = await original.stat(path);
		if (mkdirSwap !== undefined && path === mkdirSwap.parent) {
			const { parent, outside } = mkdirSwap;
			mkdirSwap = undefined;
			await original.rename(parent, `${parent}.real`);
			await original.symlink(outside, parent);
		}
		return answer;
	},
	open: async (...args: Parameters<typeof fs.open>) => {
		if (parentOpenSwap !== undefined && args[0] === parentOpenSwap.target) {
			const { parent, outside } = parentOpenSwap;
			parentOpenSwap = undefined;
			await original.rename(parent, `${parent}.real`);
			await original.symlink(outside, parent);
		}
		return original.open(...args);
	},
}));

// Import after the mock is registered: a static import would capture the real functions.
const { createFsPlugin } = await import("@/plugins/fs");

type Plugin = ReturnType<typeof createFsPlugin>;

afterEach(() => {
	statSwap = undefined;
	mkdirSwap = undefined;
	parentOpenSwap = undefined;
});

async function call<T>(plugin: Plugin, name: string, args: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

async function layout() {
	const base = await original.realpath(await original.mkdtemp(join(tmpdir(), "crust-fs-swap-")));
	const inside = join(base, "inside");
	const outside = join(base, "outside");
	await original.mkdir(inside);
	await original.mkdir(outside);
	return {
		base,
		inside,
		outside,
		plugin: createFsPlugin({ allow: [inside], root: join(base, "state") }),
	};
}

describe("a path swapped between the check and the use", () => {
	test("stat refuses a file replaced by a symlink to an outside file", async () => {
		const { base, inside, outside, plugin } = await layout();
		try {
			const file = join(inside, "note.md");
			const secret = join(outside, "secret.md");
			await original.writeFile(file, "short", "utf8");
			await original.writeFile(secret, Buffer.alloc(4096, 1));
			statSwap = { target: file, secret, calls: 0 };
			// Before the fix this answers the secret's size (4096), not the 5-byte file approved.
			const answer = await call<{ size: number }>(plugin, "stat", { path: file }).catch(
				(failure: { code?: string }) => failure,
			);
			expect(answer).toMatchObject({ code: "outside-scope" });
		} finally {
			await original.rm(base, { recursive: true, force: true });
		}
	});

	test("stat refuses a file reached through a parent replaced inside the open", async () => {
		const { base, inside, outside, plugin } = await layout();
		try {
			const parent = join(inside, "parent");
			await original.mkdir(parent);
			const file = join(parent, "note.md");
			await original.writeFile(file, "short", "utf8");
			await original.writeFile(join(outside, "note.md"), Buffer.alloc(4096, 1));
			parentOpenSwap = { target: file, parent, outside };
			// O_NOFOLLOW does not see a parent swap, so only the descriptor's dev/ino can refuse.
			const answer = await call<{ size: number }>(plugin, "stat", { path: file }).catch(
				(failure: { code?: string }) => failure,
			);
			expect(answer).toMatchObject({ code: "outside-scope" });
		} finally {
			await original.rm(base, { recursive: true, force: true });
		}
	});

	test("mkdir refuses a parent replaced by a symlink to an outside directory", async () => {
		const { base, inside, outside, plugin } = await layout();
		try {
			const parent = join(inside, "parent");
			await original.mkdir(parent);
			mkdirSwap = { parent, outside };
			const target = join(parent, "newdir");
			const answer = await call<{ created: boolean }>(plugin, "mkdir", {
				path: target,
			}).catch((failure: { code?: string }) => failure);
			expect(answer).toMatchObject({ code: "outside-scope" });
			await expect(original.stat(join(outside, "newdir"))).rejects.toMatchObject({
				code: "ENOENT",
			});
		} finally {
			await original.rm(base, { recursive: true, force: true });
		}
	});
});

describe("stat and mkdir without a swap", () => {
	test("describe and create paths inside the scope", async () => {
		const { base, inside, plugin } = await layout();
		try {
			const file = join(inside, "note.md");
			await original.writeFile(file, "four", "utf8");
			const info = await call<{
				directory: boolean;
				size: number;
				path: string;
				modified: number;
			}>(plugin, "stat", { path: file });
			expect(info).toMatchObject({ directory: false, size: 4, path: file });
			expect(info.modified).toBeGreaterThan(0);
			const folder = join(inside, "folder");
			await original.mkdir(folder);
			expect(
				await call<{ directory: boolean; size: number }>(plugin, "stat", { path: folder }),
			).toMatchObject({ directory: true, size: 0 });
			const made = await call<{ path: string; created: boolean }>(plugin, "mkdir", {
				path: join(inside, "a", "b"),
			});
			expect(made).toEqual({ path: join(inside, "a", "b"), created: true });
			expect((await original.stat(join(inside, "a", "b"))).isDirectory()).toBe(true);
		} finally {
			await original.rm(base, { recursive: true, force: true });
		}
	});

	test("a symlink inside the scope to an outside file is refused by name", async () => {
		const { base, inside, outside, plugin } = await layout();
		try {
			const secret = join(outside, "secret.md");
			await original.writeFile(secret, "secret", "utf8");
			const link = join(inside, "leak.md");
			await original.symlink(secret, link);
			await expect(call(plugin, "stat", { path: link })).rejects.toMatchObject({
				code: "outside-scope",
			});
			await expect(
				call(plugin, "mkdir", { path: join(link, "child") }),
			).rejects.toMatchObject({
				code: "outside-scope",
			});
		} finally {
			await original.rm(base, { recursive: true, force: true });
		}
	});
});
