import { describe, expect, test } from "bun:test";
import {
	cpuAtMs,
	makeRusageReader,
	measure,
	type RusageSymbols,
} from "./startup-cpu-attribution.ts";
import { MAX_LOAD_ENV, REFUSED_EXIT } from "./startup-budget-summary.ts";

/** A fake libproc table: timebase 125/3 (24 MHz, this machine) and one known rusage struct. */
function fakeSymbols(userTicks: bigint, sysTicks: bigint, rc = 0) {
	const seen: { pid?: number; flavor?: number } = {};
	const symbols: RusageSymbols = {
		mach_timebase_info: (buffer) => {
			const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
			view.setUint32(0, 125, true);
			view.setUint32(4, 3, true);
			return 0;
		},
		proc_pid_rusage: (pid, flavor, buffer) => {
			seen.pid = pid;
			seen.flavor = flavor;
			const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
			view.setBigUint64(16, userTicks, true);
			view.setBigUint64(24, sysTicks, true);
			return rc;
		},
	};
	return { symbols, seen };
}

describe("makeRusageReader", () => {
	test("converts a known rusage_info_v4 struct through the mach timebase", () => {
		const { symbols, seen } = fakeSymbols(4_800_000n, 240_000n);
		const read = makeRusageReader(symbols)(4242);
		expect(seen).toEqual({ pid: 4242, flavor: 4 });
		expect(read?.userMs).toBeCloseTo(200, 6);
		expect(read?.sysMs).toBeCloseTo(10, 6);
	});

	test("a failed read answers undefined, never stale buffer values", () => {
		const { symbols } = fakeSymbols(4_800_000n, 240_000n, -1);
		expect(makeRusageReader(symbols)(4242)).toBeUndefined();
	});
});

describe("cpuAtMs", () => {
	const stamps = [
		{ atMs: 0, userMs: 0, sysMs: 0 },
		{ atMs: 100, userMs: 50, sysMs: 10 },
		{ atMs: 200, userMs: 150, sysMs: 20 },
	];

	test("interpolates linearly between stamps", () => {
		expect(cpuAtMs(stamps, 50)).toEqual({ userMs: 25, sysMs: 5 });
		expect(cpuAtMs(stamps, 150)).toEqual({ userMs: 100, sysMs: 15 });
	});

	test("clamps outside the stamp range", () => {
		expect(cpuAtMs(stamps, -10)).toEqual({ userMs: 0, sysMs: 0 });
		expect(cpuAtMs(stamps, 999)).toEqual({ userMs: 150, sysMs: 20 });
	});

	test("refuses an empty stamp set", () => {
		expect(() => cpuAtMs([], 0)).toThrow(/no rusage stamps/);
	});
});

describe("measure refusal", () => {
	test("over the load ceiling it refuses and launches nothing", async () => {
		let launches = 0;
		process.env[MAX_LOAD_ENV] = "0";
		try {
			const code = await measure(5, {
				preflight: async () => {},
				measureOnce: async () => {
					launches += 1;
					throw new Error("launch attempted on a refused run");
				},
			});
			expect(code).toBe(REFUSED_EXIT);
		} finally {
			delete process.env[MAX_LOAD_ENV];
		}
		expect(launches).toBe(0);
	});
});
