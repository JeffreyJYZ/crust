/**
 * `crust:logging`'s test plumbing: one scratch root per test, a typed call into the command table, a
 * plugin pinned to one timestamp, and the parsed records the file currently holds. Split out so the
 * write suite and the tail suite name one copy rather than two.
 */

import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type LogRecord, parseLine } from "@/logging";
import { createLoggingPlugin, type LogLevel } from "@/plugins/logging";

export const AT = Date.parse("2026-11-15T00:00:00.000Z");

export async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-logging-"));
}

export function call<T>(
	plugin: ReturnType<typeof createLoggingPlugin>,
	name: string,
	args?: unknown,
): Promise<T> {
	const table = plugin.commands as unknown as Record<string, (input?: unknown) => Promise<T>>;
	const handler = table[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return handler(args);
}

export function pluginAt(root: string, level?: LogLevel): ReturnType<typeof createLoggingPlugin> {
	return createLoggingPlugin({ root, now: () => AT, level });
}

export async function recordsOf(root: string): Promise<LogRecord[]> {
	const text = await readFile(join(root, "logs", "app.jsonl"), "utf8");
	return text
		.split("\n")
		.filter(Boolean)
		.map((line) => parseLine(line))
		.filter((line): line is LogRecord => line !== undefined && !("raw" in line));
}
