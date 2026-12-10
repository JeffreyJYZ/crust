/**
 * AppKit-only floor probe for the 318 ms create segment. One arm per process.   probe-run -c 'timeout 20 bun scripts/perf/startup-bare.ts measure --arm bare-inline --label bare-inline-1'
 *   bun scripts/perf/startup-bare.ts summary --arm bare-inline
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { startBridge } from "../../src/bridge/server.ts";
import { definePlugin } from "../../src/plugins/define.ts";
import {
	CONTENT_WORLD_SOURCE,
	PAGE_BRIDGE_SOURCE,
} from "../../src/platform/darwin/content-world-source.ts";
import { ARMS } from "./startup-bare-arms.ts";
import {
	barePage,
	type BarePixels,
	capturePixels,
	type MeasureOptions,
} from "./startup-bare-capture.ts";
import { summary } from "./startup-bare-summary.ts";
import { runConditions, snapshot } from "./conditions.ts";
import { bareNative } from "./startup-bare-native.ts";
import { selfCpuMark, type CpuMark } from "../../src/cli/perf/cpu-rusage.ts";
import { spanSnapshot } from "./span-snapshot.ts";

const processStart =
	Date.now() - (typeof process.uptime === "function" ? process.uptime() * 1000 : 0);
const marks: Record<string, number> = { processStart: 0 };
const cpuMarks: Record<string, CpuMark> = {};
const mark = (name: string): void => {
	marks[name] = Date.now() - processStart;
	const cpu = selfCpuMark();
	if (cpu !== undefined) cpuMarks[name] = cpu;
};
mark("firstLine");

const root = resolve(import.meta.dir, "../..");
const samples = resolve(root, "docs/reviews/perf/startup");
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const cstr = (text: string): Uint8Array => new TextEncoder().encode(`${text}\0`);

export async function measure(
	armName: string,
	label: string,
	options: MeasureOptions = {},
): Promise<number> {
	const arm = ARMS[armName];
	if (process.platform !== "darwin" || arm === undefined) {
		console.log(`startup-bare: FAIL unknown arm ${armName}`);
		return 1;
	}
	if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(label)) {
		console.log(`startup-bare: FAIL bad label ${label}`);
		return 1;
	}
	const startSnapshot = spanSnapshot(snapshot, mark);
	const page = barePage(options.styled);
	let bridge: Awaited<ReturnType<typeof startBridge>> | undefined;
	const publicDir = mkdtempSync(join(tmpdir(), "crust-bare-page-"));
	writeFileSync(join(publicDir, "index.html"), page, "utf8");
	const openBridge = (): void => {
		bridge = startBridge({
			handlers: [definePlugin({ name: "bare", commands: { ping: () => true } })],
			root: publicDir,
			port: 0,
		});
	};
	if (arm.bridge) openBridge();
	mark("bridgeDone");
	const native = bareNative();
	mark("nativeReady");
	let done = false;
	let menuItems = -1;
	let pixels: BarePixels;
	const cleanup = (): void => {
		try {
			native.bare_destroy();
		} catch {
			// Already torn down; exit handlers cannot report.
		}
	};
	process.on("exit", cleanup);
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
		process.on(signal, () => {
			cleanup();
			process.kill(process.pid, signal);
		});
	try {
		const web = native.bare_create(
			240,
			160,
			arm.flags,
			cstr(CONTENT_WORLD_SOURCE),
			cstr(PAGE_BRIDGE_SOURCE),
		);
		if (!web) throw new Error("bare_create returned null");
		mark("windowCreated");
		if (arm.deferBeforeLoad && bridge === undefined) {
			openBridge();
			mark("bridgeDone");
		}
		if (arm.load === "html") {
			if (armName === "bare-sync") native.bare_load_sync();
			else native.bare_load_html(cstr(page));
		} else {
			// A document route needs a token; the negative arm points at a closed port.
			const url =
				bridge === undefined
					? "http://127.0.0.1:1/?token=none"
					: `${bridge.url}/?token=${bridge.token}`;
			native.bare_load_url(cstr(url));
		}
		mark("loadIssued");
		const deadline =
			performance.now() + (arm.load === "url" && bridge === undefined ? 4_000 : 10_000);
		while (!done && performance.now() < deadline) {
			native.bare_pump();
			done = native.bare_done() === 1;
			if (!done) await sleep(5);
		}
		mark(done ? "firstRaf" : "timedOut");
		// What the first frame was drawn under (live bar, window-server pixels), read after the paint mark so timing stays the arm's.
		menuItems = native.bare_menu_items();
		mark("menuRead");
		if (options.capture && done) {
			// The rAF fires before the window server holds the frame: measured white at
			// 0 and 2 drains, the page's own colours at 4. Settle six before the copy.
			for (let i = 0; i < 6; i++) native.bare_pump();
			pixels = capturePixels(native.bare_window_handle());
			mark("captured");
		}
		if (arm.after && done) {
			openBridge();
			mark("bridgeAfterPaint");
		}
	} finally {
		cleanup();
		process.removeListener("exit", cleanup);
		await bridge?.stop();
		await rm(publicDir, { recursive: true, force: true });
	}
	const [start, end] = await Promise.all([startSnapshot, snapshot()]);
	const record = {
		label,
		arm: armName,
		mode: armName,
		marks,
		cpuMarks,
		segments: {
			prelude: marks.firstLine ?? 0,
			conditions: (marks.conditionsDone ?? 0) - (marks.firstLine ?? 0),
			bridge: (marks.bridgeDone ?? 0) - (marks.conditionsDone ?? 0),
			cc: (marks.nativeReady ?? 0) - (marks.bridgeDone ?? 0),
			window: (marks.windowCreated ?? 0) - (marks.nativeReady ?? 0),
			loadIssue: (marks.loadIssued ?? 0) - (marks.windowCreated ?? 0),
			firstRaf: (marks.firstRaf ?? marks.timedOut ?? 0) - (marks.loadIssued ?? 0),
		},
		totalMs: marks.firstRaf ?? marks.timedOut ?? 0,
		painted: done,
		menuItems,
		page: options.styled ? "styled" : "plain",
		pixels,
		scriptBytes: CONTENT_WORLD_SOURCE.length + PAGE_BRIDGE_SOURCE.length,
		conditions: runConditions(start, end),
	};
	mkdirSync(samples, { recursive: true });
	await writeFile(join(samples, `${label}.json`), `${JSON.stringify(record, null, 2)}\n`, "utf8");
	console.log(
		`startup-bare ${label}/${armName}: ${record.totalMs} ms painted=${done} contaminated=${record.conditions.contaminated} load ${record.conditions.start.load.one.toFixed(2)}`,
	);
	return done ? 0 : 1;
}

const cli = cac("startup-bare");
cli.command("measure", "run one arm")
	.option("--arm <name>", Object.keys(ARMS).join(" | "), { default: "bare-inline" })
	.option("--label <name>", "sample label", { default: "bare-inline" })
	.option("--capture", "copy the window server's pixels after first paint")
	.option("--styled", "load the styled page, so a white capture is a failure");
cli.command("summary", "p50/p95 for one arm").option("--arm <name>", "arm name", {
	default: "bare-inline",
});
const parsed = cli.parse(["bun", "startup-bare", ...process.argv.slice(2)], { run: false });
mark("cliParsed");
if (process.argv[2] === "measure") {
	process.exitCode = await measure(
		String(parsed.options.arm ?? "bare-inline"),
		String(parsed.options.label ?? "bare-inline"),
		{ capture: parsed.options.capture === true, styled: parsed.options.styled === true },
	);
} else if (process.argv[2] === "summary") {
	process.exitCode = await summary(samples, String(parsed.options.arm ?? "bare-inline"));
} else {
	cli.outputHelp();
	process.exitCode = 1;
}
