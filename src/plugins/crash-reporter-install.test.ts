/**
 * `crust:crash-reporter`'s arming half, with a fake native and no real handler: install arms the record
 * path, uninstall disarms, a refused disarm reports the native flag rather than a restored default, and a
 * moved log must not move the record the guard reads. Split from `crash-reporter.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { crashRecordPath } from "@/platform/darwin/crash-record";
import { type CrashNative, createCrashReporterPlugin } from "@/plugins/crash-reporter";
import { isNotImplemented } from "@/plugins/define";
import { fakeNative, RUNNING, tempDir } from "./crash-reporter-fixture.ts";

describe("crash-reporter install", () => {
	test("install arms the record path and uninstall disarms", async () => {
		const root = await tempDir();
		const { native, calls } = fakeNative();
		const plugin = createCrashReporterPlugin({
			root,
			guard: RUNNING,
			native,
		});
		expect(plugin.commands.install()).toEqual({
			armed: true,
			reason: "armed",
			record: crashRecordPath(root),
			root,
		});
		expect(plugin.commands.uninstall()).toEqual({
			armed: false,
			status: 0,
			reason: "disarmed",
		});
		expect(calls).toEqual([`arm ${crashRecordPath(root)}`, "disarm"]);
	});

	test("a failed disarm reports the native armed flag and status, not a restored default", async () => {
		const root = await tempDir();
		const native: CrashNative = {
			arm: () => ({ armed: true, status: 0, reason: "armed" }),
			disarm: () => ({
				armed: true,
				status: 3,
				reason: "sigaction refused the default",
			}),
		};
		const plugin = createCrashReporterPlugin({
			root,
			guard: RUNNING,
			native,
		});
		expect(plugin.commands.uninstall()).toEqual({
			armed: true,
			status: 3,
			reason: "sigaction refused the default",
		});
	});

	test("a running guard without the native half refuses install, naming the handler", async () => {
		const root = await tempDir();
		const plugin = createCrashReporterPlugin({ root, guard: RUNNING });
		for (const result of [plugin.commands.install(), plugin.commands.uninstall()]) {
			expect(isNotImplemented(result)).toBe(true);
			if (isNotImplemented(result)) expect(result.requires).toBe("armCrashHandlers()");
		}
	});

	test("install still arms the record in the data root after configure repoints the log", async () => {
		const root = await tempDir();
		const sub = join(root, "reports");
		await mkdir(sub, { recursive: true });
		const { native, calls } = fakeNative();
		const plugin = createCrashReporterPlugin({
			root,
			guard: RUNNING,
			native,
		});
		plugin.commands.configure({ dir: sub });
		plugin.commands.install();
		// The guard reads `crash-record.bin` from the data root, so a moved log must not move it.
		expect(calls).toEqual([`arm ${crashRecordPath(root)}`]);
	});
});
