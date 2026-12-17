/**
 * JS-side proof of the traversal contract, independent of any native backend: identity is checked
 * at the root and at every component, missing components are created from the verified handle, and
 * every handle is released even when a check refuses.
 */

import { describe, expect, test } from "bun:test";
import {
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rename,
	rm,
	symlink,
	writeFile,
	lstat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { withParent } from "@/plugins/fs-handle.ts";
import { createFakeBackend } from "@/plugins/fs-mutate-fake.ts";
import type { ScopedPath } from "@/plugins/fs-mutate-types.ts";
import { writeScoped } from "@/plugins/fs-write.ts";
import { createFsPlugin } from "@/plugins/fs.ts";

type Plugin = ReturnType<typeof createFsPlugin>;

async function call<T>(plugin: Plugin, name: string, args: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

async function layout() {
	const base = await realpath(await mkdtemp(join(tmpdir(), "crust-fs-fake-")));
	const inside = join(base, "inside");
	const outside = join(base, "outside");
	await mkdir(inside);
	await mkdir(outside);
	return { base, inside, outside };
}

async function existing(path: string): Promise<boolean> {
	return await lstat(path).then(
		() => true,
		() => false,
	);
}

describe("descriptor walk against an injectable backend", () => {
	test("a root whose identity changed is refused and releases its handle", async () => {
		const { base, inside, outside } = await layout();
		const backend = createFakeBackend();
		try {
			const info = await lstat(inside);
			await rename(inside, `${inside}.real`);
			await symlink(outside, inside);
			const scopedPath: ScopedPath = {
				path: inside,
				approved: join(inside, "note.md"),
				guard: async () => undefined,
				prefix: inside,
				prefixIdentity: { dev: info.dev, ino: info.ino },
				parent: inside,
				leaf: "note.md",
				chain: [],
				missing: [],
			};
			const answer = await withParent(backend, scopedPath, async () => "ok").catch(
				(failure: { kind?: string }) => failure,
			);
			expect(answer).toMatchObject({ kind: "outside-scope" });
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("a component replaced by a symlink is refused before any write", async () => {
		const { base, inside, outside } = await layout();
		const parent = join(inside, "parent");
		await mkdir(parent);
		await writeFile(join(outside, "note.md"), "outside", "utf8");
		const backend = createFakeBackend({
			openDir: async (walked, name) => {
				if (name === "parent") {
					await rename(parent, `${parent}.real`);
					await symlink(outside, parent);
				}
			},
		});
		try {
			const plugin = createFsPlugin({ allow: [inside], root: join(base, "state") }, backend);
			const answer = await call(plugin, "writeTextFile", {
				path: join(parent, "note.md"),
				contents: "NEW",
			}).catch((failure: { code?: string }) => failure);
			expect(answer).toMatchObject({ code: "outside-scope" });
			expect(await readFile(join(outside, "note.md"), "utf8")).toBe("outside");
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("missing parent components are created from the verified handle", async () => {
		const { base, inside } = await layout();
		const backend = createFakeBackend();
		try {
			const plugin = createFsPlugin({ allow: [inside], root: join(base, "state") }, backend);
			const target = join(inside, "a", "b", "note.md");
			const answer = await call<{ bytes: number }>(plugin, "writeTextFile", {
				path: target,
				contents: "deep",
			});
			expect(answer).toEqual({ bytes: 4 });
			expect(await readFile(target, "utf8")).toBe("deep");
			expect(await existing(join(inside, "a", "b"))).toBe(true);
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("writeScoped creates an exclusive target without pre-truncating an existing one", async () => {
		const { base, inside } = await layout();
		const backend = createFakeBackend();
		try {
			const file = join(inside, "note.md");
			await writeFile(file, "long", "utf8");
			const info = await lstat(file);
			const scopedPath: ScopedPath = {
				path: file,
				approved: file,
				guard: async () => undefined,
				fileIdentity: { dev: info.dev, ino: info.ino },
				prefix: inside,
				prefixIdentity: { dev: (await lstat(inside)).dev, ino: (await lstat(inside)).ino },
				parent: inside,
				leaf: "note.md",
				chain: [],
				missing: [],
			};
			await writeScoped(backend, scopedPath, new Uint8Array([1]));
			expect(await readFile(file)).toEqual(Buffer.from([1]));
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});

	test("an exclusive create that collides is refused as outside-scope", async () => {
		const { base, inside } = await layout();
		const backend = createFakeBackend({
			openFile: async (parent, name) => {
				await writeFile(join(parent, name), "raced", "utf8");
			},
		});
		try {
			const file = join(inside, "note.md");
			const plugin = createFsPlugin({ allow: [inside], root: join(base, "state") }, backend);
			const answer = await call(plugin, "writeTextFile", {
				path: file,
				contents: "NEW",
			}).catch((failure: { code?: string }) => failure);
			expect(answer).toMatchObject({ code: "outside-scope" });
			expect(await readFile(file, "utf8")).toBe("raced");
			expect(backend.openHandles()).toBe(0);
		} finally {
			await rm(base, { recursive: true, force: true });
		}
	});
});
