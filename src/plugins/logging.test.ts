/**
 * `crust:logging`'s command surface against a temp root: the level filter, the JSONL append, and the two
 * hunt-50 findings that must not survive — a sink-error line never appears in `tail`, and `WriteResult.line`
 * is absent when nothing was stored. `tail`'s filters live in `logging-tail.test.ts`. Nothing here writes
 * outside the temp directory.
 */

import { describe, expect, test } from "bun:test";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { resetLogger } from "@/logging";
import { createLoggingPlugin, type TailResult, type WriteResult } from "@/plugins/logging";
import { AT, call, pluginAt, recordsOf, scratch } from "./logging-fixture.ts";

describe("logging.write", () => {
	test("a line below the level is dropped before it reaches the file", async () => {
		const root = await scratch();
		try {
			const plugin = pluginAt(root);
			expect(
				await call<WriteResult>(plugin, "write", {
					level: "debug",
					message: "detail",
				}),
			).toEqual({
				written: false,
				reason: "below-level",
			});
			expect(
				await call<WriteResult>(plugin, "write", {
					level: "nope",
					message: "bad",
				}),
			).toEqual({
				written: false,
				reason: "bad-level",
			});
			expect(
				await readFile(join(root, "logs", "app.jsonl"), "utf8").catch(() => undefined),
			).toBe(undefined);
		} finally {
			resetLogger();
			await rm(root, { recursive: true, force: true });
		}
	});

	test("stores one JSON object per line with the record's core fields", async () => {
		const root = await scratch();
		try {
			const written = await call<WriteResult>(pluginAt(root), "write", {
				level: "info",
				message: "hello disk",
			});
			expect(written.written).toBe(true);
			expect(written.path).toBe(join(root, "logs", "app.jsonl"));
			expect(JSON.parse(written.line as string)).toMatchObject({
				level: "info",
				source: "plugin",
				event: "log.write",
				msg: "hello disk",
				pid: process.pid,
			});
			const [record] = await recordsOf(root);
			expect(record?.ts).toBe("2026-11-15T00:00:00.000Z");
			expect(record?.seq).toBeGreaterThan(0);
		} finally {
			resetLogger();
			await rm(root, { recursive: true, force: true });
		}
	});

	test("hunt-50 13/3: WriteResult.line is absent when nothing was stored", async () => {
		// `/dev/null/nope` cannot become a directory, so the append fails on the first write.
		const plugin = createLoggingPlugin({
			root: "/dev/null/nope",
			now: () => AT,
		});
		const failed = await call<WriteResult>(plugin, "write", {
			level: "info",
			message: "never",
		});
		expect(failed.written).toBe(false);
		expect(failed.reason).toBe("sink-error");
		expect(failed.line).toBeUndefined();
		expect(failed.path).toBeUndefined();
		resetLogger();
	});

	test("hunt-50 13/2: tail never shows a line the sink refused", async () => {
		const plugin = createLoggingPlugin({
			root: "/dev/null/nope",
			now: () => AT,
		});
		await call<WriteResult>(plugin, "write", {
			level: "info",
			message: "never-on-disk",
		});
		const tail = await call<TailResult>(plugin, "tail", {});
		expect(tail.records).toEqual([]);
		resetLogger();
	});
});
