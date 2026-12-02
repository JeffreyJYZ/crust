/**
 * `crust:logging`'s `tail` against a temp root: parsed records newest-last, the level/source/since/limit
 * filters, and a corrupt line coming back as raw rather than breaking the read. Split from
 * `logging.test.ts` for the line cap; the write side lives there.
 */

import { describe, expect, test } from "bun:test";
import { appendFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { configureLogger, flushLogger, resetLogger, tailRecords, writeRecord } from "@/logging";
import type { TailResult } from "@/plugins/logging";
import { AT, call, pluginAt, scratch } from "./logging-fixture.ts";

describe("logging.tail", () => {
	test("answers parsed records, newest last, filtered by level, source and since", async () => {
		const root = await scratch();
		try {
			configureLogger({ root, level: "debug", now: () => AT });
			await writeRecord({
				level: "debug",
				source: "app",
				event: "app.log",
				msg: "quiet",
			});
			await writeRecord({
				level: "info",
				source: "bridge",
				event: "bridge.invoke",
				msg: "call",
			});
			await writeRecord({
				level: "warn",
				source: "page",
				event: "page.console",
				msg: "warned",
			});
			await flushLogger();

			const all = await tailRecords({});
			expect(all.records.map((record) => ("raw" in record ? "raw" : record.event))).toEqual([
				"app.log",
				"bridge.invoke",
				"page.console",
			]);
			const warnUp = await tailRecords({ level: "warn" });
			expect(warnUp.records.map((record) => ("raw" in record ? "raw" : record.msg))).toEqual([
				"warned",
			]);
			const bridges = await tailRecords({ source: "bridge" });
			expect(
				bridges.records.map((record) => ("raw" in record ? "raw" : record.event)),
			).toEqual(["bridge.invoke"]);
			const recent = await tailRecords({ since: AT + 1 });
			expect(recent.records).toEqual([]);
			const limited = await tailRecords({ limit: 1 });
			expect(
				limited.records.map((record) => ("raw" in record ? "raw" : record.event)),
			).toEqual(["page.console"]);
		} finally {
			resetLogger();
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a corrupt line comes back as raw rather than breaking the read", async () => {
		const root = await scratch();
		try {
			const plugin = pluginAt(root);
			await call(plugin, "write", { level: "info", message: "good" });
			await appendFile(join(root, "logs", "app.jsonl"), "not json\n", "utf8");
			const tail = await call<TailResult>(plugin, "tail", { limit: 10 });
			expect(tail.records[0]).toMatchObject({ event: "log.write" });
			expect(tail.records[1]).toMatchObject({ raw: "not json" });
		} finally {
			resetLogger();
			await rm(root, { recursive: true, force: true });
		}
	});
});
