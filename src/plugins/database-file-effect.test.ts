/**
 * S1: SQLite's `sqlite3_stmt_readonly` bit is the *row* boundary, not the file boundary. `REINDEX`
 * reports readonly=1 and executes from `query`/`get`, and it rewrites the database file. A page
 * granted only `query` must not be able to change a byte, so the read commands refuse a statement
 * whose effect is on the file rather than on rows.
 *
 * The proof is bytes, not rows: hash the whole `notes.sqlite*` set before and after the sweep.
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	createDatabasePlugin,
	type ExecResult,
	type OpenResult,
	type SqlFailure,
} from "@/plugins/database";

type Plugin = ReturnType<typeof createDatabasePlugin>;

async function writable(): Promise<{
	plugin: Plugin;
	handle: string;
	root: string;
}> {
	const root = await mkdtemp(join(tmpdir(), "crust-db-file-"));
	const plugin = createDatabasePlugin({ root });
	const open = (await plugin.commands.open({ name: "notes" })) as OpenResult | SqlFailure;
	if (open.ok !== true) throw new Error(`open refused: ${open.message}`);
	const made = (await plugin.commands.exec({
		handle: open.handle,
		sql: "CREATE TABLE t (v INTEGER); CREATE INDEX i ON t (v)",
	})) as ExecResult;
	if (made.ok !== true) throw new Error("create refused");
	return { plugin, handle: open.handle, root };
}

/** A digest over every file the database set owns, names included. */
async function fingerprint(root: string): Promise<string> {
	const hash = createHash("sha256");
	for (const name of (await readdir(root)).sort()) {
		hash.update(name);
		hash.update(await readFile(join(root, name)));
	}
	return hash.digest("hex");
}

describe("a query-only page cannot change the file", () => {
	test("REINDEX through query is refused and leaves the file byte-identical", async () => {
		const { plugin, handle, root } = await writable();
		try {
			const before = await fingerprint(root);
			const answer = (await plugin.commands.query({
				handle,
				sql: "REINDEX",
			})) as SqlFailure;
			expect(answer.ok).toBe(false);
			expect(answer.message).toContain("REINDEX");
			expect(await fingerprint(root)).toBe(before);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("the PRAGMA sweep through query leaves the file byte-identical", async () => {
		const { plugin, handle, root } = await writable();
		try {
			const before = await fingerprint(root);
			for (const sql of [
				"PRAGMA writable_schema=ON",
				"PRAGMA auto_vacuum=FULL",
				"PRAGMA foreign_keys=OFF",
				"PRAGMA journal_mode=WAL",
				"REINDEX i",
			]) {
				await plugin.commands.query({ handle, sql }).catch(() => undefined);
			}
			expect(await fingerprint(root)).toBe(before);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
