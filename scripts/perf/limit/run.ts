/**
 * WebKit frame-capacity probe. Boots one offscreen 1800x1280-point WKWebView, then drives every
 * axis from `spec.json` through three interleaved rounds. Each sample is one frame's work issued and
 * forced to completion, so pacing never caps the number. CPU per second for WebContent and the WebKit
 * GPU process is sampled during each config, and load is labelled per round.
 * Usage: bun scripts/perf/limit/run.ts [--rounds 3] [--ms 1500] [--out <json>]
 */
import { resolve } from "node:path";
import { snapshot } from "../../../src/cli/perf/conditions.ts";
import { children, frontmost, rusage } from "../frame/proc.ts";
import { bootLimit, type LimitBoot } from "./boot.ts";
import {
	baseConfigs,
	type Cfg,
	type LimitSpec,
	rampAdditions,
} from "./configs.ts";
import { finishRun } from "./report.ts";
import { median, type PageRow, type RoundLoad, type Row } from "./stats.ts";

const root = resolve(import.meta.dir, "../../..");
const publicDir = resolve(root, "examples/perf-probe/public/limit");
const spec = (await Bun.file(
	resolve(publicDir, "spec.json"),
).json()) as LimitSpec;
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
	const at = argv.indexOf(`--${name}`);
	return at >= 0 && argv[at + 1] ? (argv[at + 1] as string) : fallback;
};
const ROUNDS = Number(flag("rounds", "3"));
const MS = Number(flag("ms", "1500"));
const OUT = flag("out", "");
const WARMUP_MS = 400;
const DEADLINE_MS = 260_000;

const sleep = (ms: number): Promise<void> =>
	new Promise((done) => setTimeout(done, ms));

function cpuPerSecond(
	a: { userMs: number; sysMs: number } | undefined,
	b: { userMs: number; sysMs: number } | undefined,
	seconds: number,
): number | null {
	if (a === undefined || b === undefined || seconds <= 0) return null;
	return (b.userMs + b.sysMs - (a.userMs + a.sysMs)) / 1000 / seconds;
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log("limit: FAIL needs macOS/WebKit");
		return 1;
	}
	const frontBefore = frontmost();
	const childrenBefore = children();
	const startConditions = await snapshot();
	const hardDeadline = performance.now() + DEADLINE_MS;
	const configs = baseConfigs(spec);
	const rows: Row[] = [];
	const rounds: RoundLoad[] = [];
	let boot: LimitBoot | undefined;
	let failure: string | null = null;
	try {
		boot = await bootLimit(publicDir);
		const { evaluate, webPid, gpuPid } = boot;
		console.log(
			`limit: webPid=${webPid} gpuPid=${gpuPid ?? "unavailable"} ` +
				`occlusion=${boot.occlusion} keepAwake=${boot.keepAwake} ${boot.info}`,
		);
		const measure = async (
			cfg: Cfg,
			round: number,
		): Promise<Row | null> => {
			const web0 = rusage(webPid);
			const gpu0 = gpuPid === null ? undefined : rusage(gpuPid);
			const reply = JSON.parse(
				await evaluate(
					`window.__limit.run(${JSON.stringify({ id: cfg.id, axis: cfg.axis, value: cfg.value, durationMs: MS })})`,
				),
			) as { ok: boolean; reason?: string; row?: PageRow };
			if (reply.ok !== true || reply.row === undefined) {
				console.log(
					`limit: ${cfg.id} unavailable: ${reply.reason ?? "no row"}`,
				);
				return null;
			}
			const page = reply.row;
			const seconds = Math.max(0.001, page.elapsedMs / 1000);
			const webCpu = cpuPerSecond(web0, rusage(webPid), seconds);
			const gpuCpu =
				gpuPid === null
					? null
					: cpuPerSecond(gpu0, rusage(gpuPid), seconds);
			return {
				...page,
				round,
				webCpu,
				gpuCpu,
				cpuWindows: 1,
			};
		};
		for (const cfg of configs) {
			await evaluate(
				`window.__limit.run(${JSON.stringify({ id: `warm-${cfg.id}`, axis: cfg.axis, value: cfg.value, durationMs: WARMUP_MS })})`,
			);
			await sleep(120);
		}
		console.log(`limit: warmup done, ${configs.length} configs`);
		for (let round = 1; round <= ROUNDS; round += 1) {
			if (performance.now() > hardDeadline)
				throw new Error("hard deadline before a round");
			const conditionsBefore = await snapshot();
			const order = [
				...configs.slice(round - 1),
				...configs.slice(0, round - 1),
			];
			for (const cfg of order) {
				if (performance.now() > hardDeadline)
					throw new Error(`hard deadline at ${cfg.id}`);
				const row = await measure(cfg, round);
				if (row !== null) rows.push(row);
			}
			const conditionsAfter = await snapshot();
			rounds.push({
				round,
				before: {
					load: conditionsBefore.load.one,
					bun: conditionsBefore.bunProcesses,
					pids: conditionsBefore.probePids.length,
				},
				after: {
					load: conditionsAfter.load.one,
					bun: conditionsAfter.bunProcesses,
					pids: conditionsAfter.probePids.length,
				},
			});
			console.log(
				`limit load r${round} ${conditionsBefore.load.one.toFixed(2)} -> ${conditionsAfter.load.one.toFixed(2)}` +
					`${conditionsBefore.load.one > 2 || conditionsAfter.load.one > 2 ? " CONTAMINATED" : ""}`,
			);
			const added = rampAdditions(spec, rows, configs);
			for (const cfg of added) {
				configs.push(cfg);
				await evaluate(
					`window.__limit.run(${JSON.stringify({ id: `warm-${cfg.id}`, axis: cfg.axis, value: cfg.value, durationMs: WARMUP_MS })})`,
				);
				await sleep(120);
				console.log(`limit: ramp adds ${cfg.id} for the next round`);
			}
		}
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	} finally {
		boot?.cleanup();
	}
	return await finishRun({
		failure,
		boot,
		childrenBefore,
		childrenAfter: children(),
		frontBefore,
		startConditions,
		endConditions: await snapshot(),
		rows,
		rounds,
		out: OUT,
		spec,
	});
}

process.exitCode = await main();
