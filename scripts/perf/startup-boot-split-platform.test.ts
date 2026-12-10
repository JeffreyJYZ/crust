import { describe, expect, test } from "bun:test";
import type { CpuMark } from "../../src/cli/perf/cpu-rusage.ts";
import { bootRows } from "./startup-boot-split.ts";

const tickMark = (userMs: number, sysMs = 0): CpuMark => ({
	userTicks: 0,
	sysTicks: 0,
	userMs,
	sysMs,
});

describe("bootRows platform start sub-phases", () => {
	test("labels by arriving mark", () => {
		const record = {
			totalMs: 100,
			marks: {
				processStart: 0,
				entryRan: 10,
				fixtureRegistered: 11,
				bridgeReady: 12,
				appKitPreflightStart: 14,
				appKitPreflightDone: 16,
				nsAppLoadReturned: 40,
				appKitStarted: 42,
				platformStarted: 43,
				readyEvent: 50,
			},
			cpuMarks: {
				entryRan: tickMark(10),
				fixtureRegistered: tickMark(11),
				bridgeReady: tickMark(12),
				appKitPreflightStart: tickMark(13),
				appKitPreflightDone: tickMark(15),
				nsAppLoadReturned: tickMark(36),
				appKitStarted: tickMark(37),
				platformStarted: tickMark(38),
				readyEvent: tickMark(45),
			},
		};
		const rows = bootRows(record);
		const byTo = new Map(rows.map((row) => [row.to, row]));
		expect(byTo.get("appKitPreflightStart")?.owner).toBe("crust");
		expect(byTo.get("appKitPreflightDone")?.label).toContain("preflight");
		expect(byTo.get("nsAppLoadReturned")?.label).toContain("NSApplicationLoad");
		expect(byTo.get("nsAppLoadReturned")?.cpuMs).toBe(21);
		expect(byTo.get("appKitStarted")?.owner).toBe("crust");
		expect(byTo.get("platformStarted")?.owner).toBe("crust");
	});
});
