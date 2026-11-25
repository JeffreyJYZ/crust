/**
 * `crust perf record`: one WebKit window, one frame sampler, one sample per second. A run that drew
 * no frames is a failure with a reason — never a JSON file that reads as a fast or slow app.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Collector } from "@/perf";
import { buildSample, type PerfSample } from "@/perf/sample.ts";
import { appRoot } from "./app-root.ts";
import { headline, summaryOf } from "./format.ts";
import { launchApp, waitForPage, type LaunchedApp } from "./launch.ts";
import { processGate, snapshot } from "./processes.ts";
import type { PerfRecordFile } from "./types.ts";

export interface RecordArgs {
	app: string;
	seconds: number;
	out: string;
	format: "json" | "text";
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function pageSamplerSource(): Promise<string> {
	const dir = mkdtempSync(join(tmpdir(), "crust-perf-sampler-"));
	try {
		const result = await Bun.build({
			entrypoints: [resolve(import.meta.dir, "page-sampler.ts")],
			outdir: dir,
			target: "browser",
			format: "iife",
		});
		if (!result.success) throw new Error(`page sampler build failed: ${result.logs.join("\n")}`);
		const output = result.outputs[0];
		if (output === undefined) throw new Error("page sampler build emitted nothing");
		return readFileSync(output.path, "utf8");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function waitForFirstFrame(collector: Collector, timeoutMs = 3000): Promise<boolean> {
	const deadline = performance.now() + timeoutMs;
	while (performance.now() < deadline) {
		const frame = collector.frame;
		if (frame !== null && frame.framesDrawn > 0) return true;
		await sleep(100);
	}
	return false;
}

function fail(message: string): number {
	console.error(`crust perf record: ${message}`);
	return 2;
}

export async function record(args: RecordArgs): Promise<number> {
	const root = await appRoot(args.app);
	if (root === undefined) return fail(`not an app: ${args.app} — no index.html or public/index.html`);
	if (!Number.isFinite(args.seconds) || args.seconds < 1) return fail("--seconds needs a positive number");
	const seconds = Math.min(Math.floor(args.seconds), 10);
	const out = resolve(args.out);
	const before = await snapshot();
	const collector = new Collector();
	let app: LaunchedApp | undefined;
	let samples: PerfSample[] = [];
	let meta: PerfRecordFile["meta"] | undefined;

	try {
		app = await launchApp(root, collector, `crust-perf-record-${process.pid}`);
		if (!(await waitForPage(app))) throw new Error("page never exposed window.crust.perf.frameReport");
		await app.evaluate(await pageSamplerSource());
		if (!(await waitForFirstFrame(collector))) {
			throw new Error("zero frames drawn — WebKit did not paint (occlusion detection must be off)");
		}
		for (let index = 0; index < seconds; index++) {
			await sleep(1000);
			samples.push(buildSample(collector, Date.now()));
		}
		meta = {
			app: root,
			seconds,
			occlusionDetectionEnabled: app.occlusionDetectionEnabled,
			occlusionState: app.occlusionState,
			keepAwake: app.keepAwake,
			activation: "none",
			processesBefore: before.bunProcesses,
			processesAfter: 0,
			recordedAt: new Date().toISOString(),
		};
	} catch (error) {
		return fail(error instanceof Error ? error.message : String(error));
	} finally {
		await app?.stop();
	}

	const after = await snapshot();
	const gate = processGate(before, after);
	console.error(gate.text);
	const summary = summaryOf(samples);
	if (meta === undefined || summary === undefined) {
		return fail("no page frame report was collected; no sample written");
	}
	if (!gate.ok) {
		await rm(out, { force: true });
		console.error("crust perf record: fail — an app process outlived the run; no sample written");
		return 1;
	}
	if (summary.frame.framesDrawn === 0) return fail("zero frames drawn; no sample written");

	meta.processesAfter = after.bunProcesses;
	const file: PerfRecordFile = { version: 1, meta, summary, samples };
	await mkdir(dirname(out), { recursive: true });
	await writeFile(out, `${JSON.stringify(file, null, 2)}\n`, "utf8");
	if (args.format === "json") console.log(JSON.stringify({ ...summary, meta, out }));
	else console.log(headline(summary));
	return 0;
}
