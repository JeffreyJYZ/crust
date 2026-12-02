/** The database file is private like store and stronghold, both when created and when reopened. */
import { describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createDatabasePlugin, type OpenResult, type SqlFailure } from "@/plugins/database";

describe("database file mode", () => {
	test("a new database is created 0600", async () => {
		const root = await mkdtemp(join(tmpdir(), "crust-db-mode-"));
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
		const root = await mkdtemp(join(tmpdir(), "crust-db-mode-"));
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
});
