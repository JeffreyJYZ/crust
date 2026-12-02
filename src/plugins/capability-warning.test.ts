/**
 * The capability half of the allow-all pair is a silent default, so the only cheap proof is that the
 * warning fires for exactly the shapes that take the open path and says nothing for a narrowed table.
 * A call with no log configured must also be a no-op — `logEvent` already guards that, and a test that
 * started an app to prove it would create a log directory as a side effect.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LogRecord } from "@/logging";
import { configureLogger, flushLogger, resetLogger } from "@/logging";

async function scratch(): Promise<string> {
	return mkdtemp(join(tmpdir(), "crust-capability-warning-"));
}

async function recordsOf(root: string): Promise<LogRecord[]> {
	const text = await readFile(join(root, "logs", "app.jsonl"), "utf8").catch(() => "");
	return text
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line) as LogRecord);
}

/** Run one warning against a real sink and return what landed. */
async function capture(security: Parameters<typeof warnOpenCapabilities>[0]) {
	const root = await scratch();
	try {
		configureLogger({ root, level: "warn" });
		warnOpenCapabilities(security);
		await flushLogger();
		return await recordsOf(root);
	} finally {
		resetLogger();
		await rm(root, { recursive: true, force: true });
	}
}

const { warnOpenCapabilities, allowsEverything } = await import("@/plugins/capability-warning.ts");

describe("the open-capability warning", () => {
	afterEach(() => resetLogger());

	test("fires once for an absent table and names the config to write", async () => {
		const records = await capture(undefined);
		expect(records).toHaveLength(1);
		expect(records[0]).toMatchObject({
			level: "warn",
			source: "plugin",
			event: "security.capabilities-open",
		});
		expect(records[0]?.msg).toContain("security.capabilities");
		expect(records[0]?.msg).toContain("updater.pubkey");
	});

	test("fires for an empty table, which is the same open path", async () => {
		const records = await capture({ capabilities: [] });
		expect(records).toHaveLength(1);
		expect(records[0]?.event).toBe("security.capabilities-open");
	});

	test("says nothing once a capability is declared", async () => {
		const records = await capture({
			capabilities: [{ name: "app", actions: ["app:greet"] }],
			grants: { main: ["app"] },
		});
		expect(records).toHaveLength(0);
	});

	test("says nothing for a table with capabilities but no grants", async () => {
		// Deny-by-default: a label with no grant holds nothing, so this is the safe shape, not the
		// open one.
		const records = await capture({
			capabilities: [{ name: "app", actions: ["app:greet"] }],
		});
		expect(records).toHaveLength(0);
	});

	test("is a no-op with no logger configured, and never throws", () => {
		resetLogger();
		expect(() => warnOpenCapabilities(undefined)).not.toThrow();
		expect(() => warnOpenCapabilities({ capabilities: [] })).not.toThrow();
	});

	test("allowsEverything matches the bridge's own open test for every shape", () => {
		expect(allowsEverything(undefined)).toBe(true);
		expect(allowsEverything({})).toBe(true);
		expect(allowsEverything({ capabilities: [] })).toBe(true);
		expect(
			allowsEverything({
				capabilities: [{ name: "a", actions: ["a:b"] }],
			}),
		).toBe(false);
	});
});
