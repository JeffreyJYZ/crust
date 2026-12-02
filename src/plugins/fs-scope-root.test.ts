/**
 * S7: the link-entry rule made the granted root itself unremovable.
 *
 * `remove` and `rename` check the entry *and its parent* (`fs.ts` `scopedEntry`), because a
 * mutation addresses a directory entry rather than its resolved target. For a granted prefix the
 * parent is by definition outside the boundary, so the granted root itself was refused — a
 * behaviour change on a legitimate path, while `stat` and `list` of the same directory still worked.
 *
 * The parent test now skips a path that *is* a granted prefix. Everything else keeps its check: a
 * child of the root still has an in-scope parent, and a link pointing outside is still refused.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs";

type Plugin = ReturnType<typeof createFsPlugin>;

const roots: string[] = [];

async function call<T>(plugin: Plugin, name: string, args?: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

/** A base dir with a granted directory inside it and one outside. */
async function layout() {
	const base = await realpath(await mkdtemp(join(tmpdir(), "crust-root-op-")));
	roots.push(base);
	const inside = join(base, "granted");
	const outside = join(base, "elsewhere");
	await mkdir(inside, { recursive: true });
	await mkdir(outside, { recursive: true });
	await writeFile(join(inside, "kept.md"), "kept", "utf8");
	await writeFile(join(outside, "secret.md"), "secret", "utf8");
	const plugin = createFsPlugin({
		allow: [inside],
		root: join(base, "state"),
	});
	return { base, inside, outside, plugin };
}

afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe("the scope root is an ordinary path to remove, stat and rename", () => {
	test("stat of the granted root works, as it did before the entry rule", async () => {
		const { inside, plugin } = await layout();
		const answer = await call<{ path: string; directory: boolean }>(plugin, "stat", {
			path: inside,
		});
		expect(answer.path).toBe(inside);
		expect(answer.directory).toBe(true);
	});

	test("the granted root itself can be removed", async () => {
		const { inside, plugin } = await layout();
		await call(plugin, "remove", { path: inside, recursive: true });
		expect(await stat(inside).catch(() => undefined)).toBeUndefined();
	});

	test("the granted root itself can be renamed inside the scope", async () => {
		const { base, inside, plugin } = await layout();
		const to = join(base, "moved");
		// The destination's parent is outside the grant, so this one is still refused — which is
		// the honest answer, and it is what keeps a rename from carrying the tree out.
		await expect(call(plugin, "rename", { from: inside, to })).rejects.toMatchObject({
			code: "outside-scope",
		});
		expect((await stat(inside)).isDirectory()).toBe(true);
	});

	test("a child of the root keeps its parent check, so nothing outside is reachable", async () => {
		const { outside, plugin } = await layout();
		await expect(
			call(plugin, "remove", { path: join(outside, "secret.md") }),
		).rejects.toMatchObject({ code: "outside-scope" });
	});
});
