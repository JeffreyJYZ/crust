import { describe, expect, test } from "bun:test";
import { bootRows, bootSplitLines, bootTotals } from "./startup-boot-split.ts";
import type { CpuMark } from "../../src/cli/perf/cpu-rusage.ts";

const tickMark = (userMs: number, sysMs = 0): CpuMark => ({
	userTicks: 0,
	sysTicks: 0,
	userMs,
	sysMs,
});

const SHIPPED = [
	"entryFirstLine",
	"conditionsDone",
	"entryRan",
	"fixtureRegistered",
	"bridgeReady",
	"platformStarted",
	"launchBegun",
	"windowsOpened",
	"pluginMountEntered",
	"corePluginsImported",
	"featurePluginsBuilt",
	"dataPluginsBuilt",
	"nativePluginsBuilt",
	"nativeHandlersRegistered",
	"readyEvent",
	"runReturned",
	"occlusionDisabled",
	"occlusionDone",
	"windowOffActiveSpace",
	"spaceWakeDone",
	"reportAt",
] as const;

/** A shipped record with known cumulative wall and CPU at every chain mark. */
function shippedRecord() {
	const marks: Record<string, number> = { processStart: 0 };
	const cpuMarks: Record<string, CpuMark> = {};
	let wall = 0;
	let cpu = 0;
	for (const name of SHIPPED) {
		wall += 10;
		cpu += 5;
		marks[name] = wall;
		cpuMarks[name] = tickMark(cpu);
	}
	return { totalMs: wall, marks, cpuMarks };
}

describe("bootRows", () => {
	test("labels the snapshot fixture, the span crust, and the occlusion fixture", () => {
		const rows = bootRows(shippedRecord());
		const byPair = new Map(rows.map((row) => [`${row.from}->${row.to}`, row]));
		expect(byPair.get("entryFirstLine->conditionsDone")?.owner).toBe("fixture");
		expect(byPair.get("entryFirstLine->conditionsDone")?.label).toContain("snapshot");
		expect(byPair.get("entryRan->fixtureRegistered")?.owner).toBe("fixture");
		expect(byPair.get("fixtureRegistered->bridgeReady")?.owner).toBe("crust");
		expect(byPair.get("windowsOpened->pluginMountEntered")?.owner).toBe("crust");
		expect(byPair.get("nativePluginsBuilt->nativeHandlersRegistered")?.owner).toBe("crust");
		expect(byPair.get("runReturned->occlusionDisabled")?.owner).toBe("fixture");
		expect(byPair.get("occlusionDone->windowOffActiveSpace")?.owner).toBe("fixture");
		expect(byPair.get("processStart->entryFirstLine")?.owner).toBe("mixed");
	});

	test("the span totals count fixture registration against crust run work", () => {
		const rows = bootRows(shippedRecord());
		const span = bootTotals(rows.filter((row) => row.inSpan));
		// entryRan->fixtureRegistered is fixture; the eleven segments after it to readyEvent are crust.
		expect(span.fixtureMs).toBe(5);
		expect(span.crustMs).toBe(55);
		expect(span.mixedMs).toBe(0);
		expect(span.cpuMs).toBe(60);
	});

	test("whole-boot totals keep the snapshot and occlusion out of crust", () => {
		const totals = bootTotals(bootRows(shippedRecord()));
		expect(totals.fixtureMs).toBeGreaterThan(totals.crustMs / 2);
		expect(totals.mixedMs).toBe(10);
	});

	test("absent subdivided marks collapse to one crust span segment", () => {
		const record = {
			totalMs: 100,
			marks: {
				processStart: 0,
				entryFirstLine: 10,
				conditionsDone: 30,
				entryRan: 32,
				fixtureRegistered: 33,
				readyEvent: 90,
				runReturned: 95,
			},
			cpuMarks: {
				entryFirstLine: tickMark(20),
				conditionsDone: tickMark(35),
				entryRan: tickMark(36),
				fixtureRegistered: tickMark(37),
				readyEvent: tickMark(120),
				runReturned: tickMark(125),
			},
		};
		const rows = bootRows(record);
		const spanRow = rows.find(
			(row) => row.from === "fixtureRegistered" && row.to === "readyEvent",
		);
		expect(spanRow?.owner).toBe("crust");
		expect(spanRow?.inSpan).toBe(true);
		expect(spanRow?.cpuMs).toBe(83);
	});

	test("a record with no rusage carries wall only and zero CPU totals", () => {
		const record = shippedRecord();
		const rows = bootRows({ totalMs: record.totalMs, marks: record.marks });
		expect(rows.every((row) => row.cpuMs === undefined)).toBe(true);
		expect(bootTotals(rows).cpuMs).toBe(0);
	});

	test("printed lines keep the segment rows and add the three totals", () => {
		const lines = bootSplitLines(shippedRecord());
		expect(lines.some((line) => line.includes("conditions snapshot [fixture]"))).toBe(true);
		expect(lines.at(-3)).toContain("boot entry->ready crust 55.000 ms fixture 5.000 ms");
		expect(lines.at(-2)).toContain("boot pre-entry crust 0.000 ms fixture 10.000 ms");
		expect(lines.at(-1)).toContain("boot whole crust");
	});

	test("the shipped race interleaves mount marks before entryRan without negative segments", () => {
		const record = {
			totalMs: 200,
			marks: {
				processStart: 0,
				entryFirstLine: 10,
				pluginMountEntered: 14,
				dataPluginsBuilt: 16,
				conditionsDone: 30,
				entryRan: 31,
				fixtureRegistered: 32,
				bridgeReady: 33,
				windowsOpened: 100,
				nativePluginsBuilt: 110,
				readyEvent: 111,
			},
			cpuMarks: {
				entryFirstLine: tickMark(10),
				pluginMountEntered: tickMark(14),
				dataPluginsBuilt: tickMark(16),
				conditionsDone: tickMark(30),
				entryRan: tickMark(31),
				fixtureRegistered: tickMark(32),
				bridgeReady: tickMark(33),
				windowsOpened: tickMark(100),
				nativePluginsBuilt: tickMark(120),
				readyEvent: tickMark(121),
			},
		};
		const rows = bootRows(record);
		expect(rows.every((row) => row.wallMs >= 0)).toBe(true);
		expect(rows.every((row) => row.cpuMs === undefined || row.cpuMs >= 0)).toBe(true);
		const span = bootTotals(rows.filter((row) => row.inSpan));
		expect(span.fixtureMs).toBe(1);
		expect(span.crustMs).toBe(89);
		expect(span.cpuMs).toBe(90);
		const mixed = rows.find(
			(row) => row.from === "dataPluginsBuilt" && row.to === "conditionsDone",
		);
		expect(mixed?.owner).toBe("mixed");
		expect(mixed?.preEntry).toBe(true);
	});
});
