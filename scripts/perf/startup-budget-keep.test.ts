import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { measureArm } from "./startup-budget-arms.ts";
import { keepSamplePath, writeKeepSummary } from "./startup-budget-keep.ts";
import type { Launch } from "./startup-budget-launch.ts";
import { summarize } from "./startup-budget-summary.ts";

/** Where the drivers write, the directory `measureArm` reads from and cleans. */
const SAMPLES_DIR = join(resolve(import.meta.dir, "../.."), "docs/reviews/perf/startup");
const SHIM = { kind: "dist", path: "/repo/dist/native/libcrust-shim-darwin-arm64.dylib" } as const;

/** A launcher that never launches: it writes the sample the driver would have, at its label. */
function fakeLaunch(totalMs: number): (cmd: string[]) => Promise<Launch> {
	return async (cmd: string[]) => {
		const at = cmd.indexOf("--label");
		const label = cmd[at + 1] as string;
		writeFileSync(
			join(SAMPLES_DIR, `${label}.json`),
			JSON.stringify({
				label,
				totalMs,
				afterSnapshotMs: totalMs - 20,
				painted: true,
				framesDrawn: 3,
				shim: SHIM,
			}),
		);
		return { code: 0, stdout: "", stderr: "" };
	};
}

describe("--keep", () => {
	test("a plain run still deletes its sample and writes nothing extra", async () => {
		const stamp = "keepplain1";
		const label = `startup-budget-platform-${stamp}-0-0`;
		const original = join(SAMPLES_DIR, `${label}.json`);
		rmSync(original, { force: true });
		const sample = await measureArm("platform", "0-0", stamp, "bare-launch", {
			launchFn: fakeLaunch(120),
		});
		expect(sample.totalMs).toBe(120);
		expect(existsSync(original)).toBe(false);
	});

	test("a kept warm-up launch survives, labelled, with its contents", async () => {
		const keepDir = mkdtempSync(join(tmpdir(), "crust-budget-keep-"));
		const stamp = "keepwarm1";
		const label = `startup-budget-platform-${stamp}-0-0`;
		try {
			rmSync(join(SAMPLES_DIR, `${label}.json`), { force: true });
			await measureArm("platform", "0-0", stamp, "bare-launch", {
				keepDir,
				warmup: true,
				launchFn: fakeLaunch(140),
			});
			expect(existsSync(join(SAMPLES_DIR, `${label}.json`))).toBe(false);
			const kept = keepSamplePath(keepDir, label, true);
			expect(kept.endsWith("-warmup.json")).toBe(true);
			const parsed = JSON.parse(readFileSync(kept, "utf8")) as {
				totalMs: number;
				shim: { kind: string };
			};
			expect(parsed.totalMs).toBe(140);
			expect(parsed.shim.kind).toBe("dist");
		} finally {
			rmSync(keepDir, { recursive: true, force: true });
		}
	});

	test("a kept measured launch survives under its plain label", async () => {
		const keepDir = mkdtempSync(join(tmpdir(), "crust-budget-keep-measured-"));
		const stamp = "keepmeas1";
		const label = `startup-budget-platform-${stamp}-0-1`;
		try {
			rmSync(join(SAMPLES_DIR, `${label}.json`), { force: true });
			await measureArm("platform", "0-1", stamp, "bare-launch", {
				keepDir,
				launchFn: fakeLaunch(150),
			});
			expect(existsSync(join(SAMPLES_DIR, `${label}.json`))).toBe(false);
			const kept = keepSamplePath(keepDir, label);
			expect(kept.endsWith("-warmup.json")).toBe(false);
			const parsed = JSON.parse(readFileSync(kept, "utf8")) as { totalMs: number };
			expect(parsed.totalMs).toBe(150);
		} finally {
			rmSync(keepDir, { recursive: true, force: true });
		}
	});

	test("a kept measured launch survives when the keep dir is the samples dir", async () => {
		const stamp = "keepalias1";
		const label = `startup-budget-platform-${stamp}-0-1`;
		const original = join(SAMPLES_DIR, `${label}.json`);
		try {
			rmSync(original, { force: true });
			await measureArm("platform", "0-1", stamp, "bare-launch", {
				keepDir: SAMPLES_DIR,
				launchFn: fakeLaunch(160),
			});
			expect(existsSync(original)).toBe(true);
			const parsed = JSON.parse(readFileSync(original, "utf8")) as { totalMs: number };
			expect(parsed.totalMs).toBe(160);
		} finally {
			rmSync(original, { force: true });
		}
	});

	test("the summary carries the printed keys: floor, appPath, shim, runs, load", () => {
		const keepDir = mkdtempSync(join(tmpdir(), "crust-budget-keep-summary-"));
		try {
			mkdirSync(keepDir, { recursive: true });
			const run = (totalMs: number) => ({ totalMs, afterSnapshotMs: totalMs });
			const repeat = (value: number) => Array.from({ length: 5 }, () => run(value));
			const result = summarize(
				{ bare: repeat(100), platform: repeat(110), app: repeat(120) },
				1.5,
				"/fixture/Startup app arm.app/Contents/MacOS/crust-app",
				{ platform: { kind: "dist" }, app: { kind: "bundle" } },
			);
			const dest = writeKeepSummary(keepDir, "summstamp", {
				floor: "bare-launch",
				...result,
			});
			const parsed = JSON.parse(readFileSync(dest, "utf8")) as Record<string, unknown>;
			expect(parsed.floor).toBe("bare-launch");
			expect(parsed.appPath).toBe("/fixture/Startup app arm.app/Contents/MacOS/crust-app");
			expect(parsed.runs).toBe(5);
			expect(parsed.load).toBe(1.5);
			expect(parsed.appOverheadP50).toBe(20);
			expect(parsed.appOverheadP95).toBe(20);
			expect((parsed.shim as { app: { kind: string } }).app.kind).toBe("bundle");
			expect((parsed.shim as { platform: { kind: string } }).platform.kind).toBe("dist");
		} finally {
			rmSync(keepDir, { recursive: true, force: true });
		}
	});
});
