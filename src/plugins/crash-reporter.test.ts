/**
 * `crust:crash-reporter` proofs that never install a real handler. Every test injects a fake native half and a fake guard state, so nothing here can fault or leave a signal handler behind in the test process.
 * What is proven is the contract: a guard that was never started is named rather than answered with an empty list, the readers report what the guard wrote, a guard-less page cannot report either, and clearing is refused from the page so it cannot erase its own evidence. The page's own reporting half is proven in `crash-reporter-page.test.ts`, and arming lives in `crash-reporter-install.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { crashLogPath, lastCrashPath } from "@/platform/darwin/crash-record";
import { crashReporterPlugin, createCrashReporterPlugin } from "@/plugins/crash-reporter";
import { isNotImplemented } from "@/plugins/define";
import { crash, RUNNING, tempDir } from "./crash-reporter-fixture.ts";

describe("crash-reporter plugin", () => {
	test("the default registration names the guard that was never started", () => {
		expect(crashReporterPlugin.name).toBe("crash-reporter");
		const results = [
			crashReporterPlugin.commands.last(),
			crashReporterPlugin.commands.list(),
			crashReporterPlugin.commands.report({ message: "boom" }),
			crashReporterPlugin.commands.clear(),
			crashReporterPlugin.commands.install(),
			crashReporterPlugin.commands.uninstall(),
		];
		for (const result of results) {
			expect(isNotImplemented(result)).toBe(true);
			if (isNotImplemented(result)) {
				expect(result.message).toBe("crash-reporter: the helper process is not running");
				expect(result.requires).toBe("startCrashGuard()");
			}
		}
	});

	test("a running guard with nothing recorded answers null and an empty list", async () => {
		const root = await tempDir();
		const plugin = createCrashReporterPlugin({ root, guard: RUNNING });
		expect(plugin.commands.last()).toEqual({ crash: null, root });
		expect(plugin.commands.list()).toEqual({ crashes: [], root });
	});

	test("last and list read what the guard wrote", async () => {
		const root = await tempDir();
		const plugin = createCrashReporterPlugin({ root, guard: RUNNING });
		await writeFile(lastCrashPath(root), JSON.stringify(crash), "utf8");
		await writeFile(
			crashLogPath(root),
			`${JSON.stringify(crash)}\n${JSON.stringify({ ...crash, signal: "SIGBUS" })}\n`,
			"utf8",
		);
		expect(plugin.commands.last()).toEqual({ crash, root });
		expect(plugin.commands.list()).toEqual({
			crashes: [crash, { ...crash, signal: "SIGBUS" }],
			root,
		});
		expect(plugin.commands.list({ limit: 1 })).toEqual({
			crashes: [{ ...crash, signal: "SIGBUS" }],
			root,
		});
	});

	test("a record written before `type` existed reads as the guard's own", async () => {
		const root = await tempDir();
		const plugin = createCrashReporterPlugin({ root, guard: RUNNING });
		const { type: _dropped, ...legacy } = crash;
		await writeFile(lastCrashPath(root), JSON.stringify(legacy), "utf8");
		await writeFile(crashLogPath(root), `${JSON.stringify(legacy)}\n`, "utf8");
		// The page half wrote nothing before this field existed, so the guard gets the credit.
		expect(plugin.commands.last()).toEqual({ crash, root });
		expect(plugin.commands.list()).toEqual({ crashes: [crash], root });
	});

	test("clear is refused from the page, and the evidence stays readable", async () => {
		const root = await tempDir();
		const plugin = createCrashReporterPlugin({ root, guard: RUNNING });
		await writeFile(lastCrashPath(root), JSON.stringify(crash), "utf8");
		await writeFile(crashLogPath(root), `${JSON.stringify(crash)}\n`, "utf8");
		const refused = plugin.commands.clear();
		expect(refused).toMatchObject({
			ok: false,
			code: "page-cannot-clear",
			root,
		});
		if (!isNotImplemented(refused) && !refused.ok) {
			expect(refused.message).toContain("clearCrashes");
			expect(refused.message).toContain(root);
		}
		// The point of the refusal: the page cannot erase what it crashed with.
		expect(plugin.commands.last()).toEqual({ crash, root });
		expect(plugin.commands.list()).toEqual({ crashes: [crash], root });
	});

	test("a guard that stopped running is refused again, not answered stale", async () => {
		const root = await tempDir();
		const guard = { running: () => false };
		const plugin = createCrashReporterPlugin({ root, guard });
		expect(isNotImplemented(plugin.commands.last())).toBe(true);
		expect(isNotImplemented(plugin.commands.report({ message: "boom" }))).toBe(true);
	});
});
