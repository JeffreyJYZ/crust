/**
 * The database file is private like store and stronghold, both when created and when reopened.
 * A SQLite database is a *set* of files: WAL mode adds `-wal` and `-shm` beside the main file, so
 * a 0600 main file with 0644 siblings leaves every checkpoint readable.
 */
import { describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	createDatabasePlugin,
	type ExecResult,
	type OpenResult,
	type SqlFailure,
} from "@/plugins/database";

const scratch = async (): Promise<string> => await mkdtemp(join(tmpdir(), "crust-db-mode-"));

/** Every file the database owns under `root`, by name. */
const setOf = (root: string): Promise<string[]> => readdir(root);

/** The mode of each `notes.sqlite*` file, for one assertion that names all three. */
async function modes(root: string): Promise<Record<string, string>> {
	const found: Record<string, string> = {};
	for (const name of await setOf(root)) {
		found[name] = ((await stat(join(root, name))).mode & 0o777).toString(8);
	}
	return found;
}

describe("database file mode", () => {
	test("a new database is created 0600", async () => {
		const root = await scratch();
		try {
			const opened = (await createDatabasePlugin({ root }).commands.open({
				name: "notes",
			})) as OpenResult | SqlFailure;
			if (opened.ok !== true) throw new Error(`open refused: ${opened.message}`);
			expect((await stat(join(root, "notes.sqlite"))).mode & 0o777).toBe(0o600);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("an already loose file is tightened on open", async () => {
		const root = await scratch();
		try {
			const file = join(root, "notes.sqlite");
			await writeFile(file, "", { mode: 0o644 });
			await chmod(file, 0o644);
			const opened = (await createDatabasePlugin({ root }).commands.open({
				name: "notes",
			})) as OpenResult | SqlFailure;
			if (opened.ok !== true) throw new Error(`open refused: ${opened.message}`);
			expect((await stat(file)).mode & 0o777).toBe(0o600);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a WAL database tightened on open carries its -wal and -shm to 0600", async () => {
		const root = await scratch();
		try {
			// Seed a database that another build left in WAL with loose siblings, then close it:
			// the sibling modes are what a shipped checkpoint would carry.
			const seeder = createDatabasePlugin({ root });
			const seeded = await seeder.commands.open({ name: "notes" });
			if (seeded.ok !== true) throw new Error(`open refused: ${seeded.message}`);
			const wal = (await seeder.commands.exec({
				handle: seeded.handle,
				sql: "PRAGMA journal_mode=WAL",
			})) as ExecResult;
			expect(wal.ok).toBe(true);
			const created = (await seeder.commands.exec({
				handle: seeded.handle,
				sql: "CREATE TABLE t (v INTEGER)",
			})) as ExecResult;
			expect(created.ok).toBe(true);
			for (const name of await setOf(root)) await chmod(join(root, name), 0o644);

			const reopened = (await createDatabasePlugin({
				root,
			}).commands.open({
				name: "notes",
			})) as OpenResult | SqlFailure;
			if (reopened.ok !== true) throw new Error(`reopen refused: ${reopened.message}`);
			const seen = await modes(root);
			expect(seen["notes.sqlite"]).toBe("600");
			// A sibling SQLite has not created yet is absent, not loose; assert whichever exist.
			if (seen["notes.sqlite-wal"] !== undefined)
				expect(seen["notes.sqlite-wal"]).toBe("600");
			if (seen["notes.sqlite-shm"] !== undefined)
				expect(seen["notes.sqlite-shm"]).toBe("600");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
