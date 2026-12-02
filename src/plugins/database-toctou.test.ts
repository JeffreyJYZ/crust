/**
 * The path the database scope checks must be the path SQLite opens. A symlink is repointed at an
 * outside database inside the `realpath` call that approves it: a plugin that reopens the caller's
 * raw name reads the secret, one that opens the canonical name reads the approved decoy.
 */

import { afterEach, describe, expect, mock, test } from "bun:test";
import { Database } from "bun:sqlite";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const original = { ...fs };
let link: string | undefined;
let decoy: string | undefined;
let swaps = 0;

mock.module("node:fs/promises", () => ({
	...original,
	realpath: async (path: string) => {
		if (link !== undefined && decoy !== undefined && path === link) {
			swaps++;
			// The check is still allowed to see the in-scope decoy, but by the time the file is
			// opened the directory entry points at the out-of-scope database.
			await original.rename(join(dirname(link), "swapped.sqlite"), link);
			return await original.realpath(decoy);
		}
		return await original.realpath(path);
	},
}));

const { createDatabasePlugin, ensureDatabaseFile } = await import("@/plugins/database.ts");

afterEach(() => {
	link = undefined;
	decoy = undefined;
	swaps = 0;
	mock.restore();
});

async function seed(file: string, value: string): Promise<void> {
	const db = new Database(file, { create: true });
	try {
		db.exec("CREATE TABLE marker(v TEXT);");
		db.prepare("INSERT INTO marker (v) VALUES (?)").run(value);
	} finally {
		db.close();
	}
}

async function layout() {
	const root = await original.realpath(await original.mkdtemp(join(tmpdir(), "crust-db-race-")));
	decoy = join(root, "decoy.sqlite");
	const secret = join(root, "secret.sqlite");
	link = join(root, "linked.sqlite");
	await seed(decoy, "DECOY");
	await seed(secret, "SECRET");
	await original.symlink(decoy, link);
	await original.symlink(secret, join(root, "swapped.sqlite"));
	return { root, decoy, secret };
}

describe("database opens the path the scope approved", () => {
	test("ensureDatabaseFile returns the canonical file, not the caller's link", async () => {
		const { root, decoy } = await layout();
		try {
			const opened = await ensureDatabaseFile("linked", { root });
			expect(opened).toBe(decoy);
			expect(swaps).toBe(1);
		} finally {
			await original.rm(root, { recursive: true, force: true });
		}
	});

	test("a link swapped after approval cannot make SQLite open an outside database", async () => {
		const { root } = await layout();
		try {
			const plugin = createDatabasePlugin({ root });
			const opened = (await plugin.commands.open({ name: "linked" })) as {
				ok: boolean;
				handle?: string;
				path?: string;
			};
			expect(opened.ok).toBe(true);
			if (opened.handle === undefined) throw new Error("open returned no handle");
			// The answer keeps the name's path for compatibility; the bytes prove which file
			// SQLite actually opened after the link was flipped.
			expect(opened.path).toBe(join(root, "linked.sqlite"));
			const rows = (await plugin.commands.query({
				handle: opened.handle,
				sql: "SELECT v FROM marker",
			})) as { ok: boolean; rows?: Array<{ v: string }> };
			expect(rows.rows).toEqual([{ v: "DECOY" }]);
			expect(swaps).toBe(1);
		} finally {
			await original.rm(root, { recursive: true, force: true });
		}
	});
});
