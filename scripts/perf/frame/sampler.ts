/**
 * Frame-attribution sampler. Boots one stock WKWebView through `boot.ts`, then drives four scenes
 * three rounds each with a rotating order. Frame intervals come from the page and CPU comes from
 * `proc_pid_rusage`, so the report can say which process pays. No activation, no cursor, no
 * screenshot. Usage: bun scripts/perf/frame/sampler.ts [--rounds 3] [--ms 3000] [--out <json>]
 */
import { resolve } from "node:path";
import { snapshot } from "../../../src/cli/perf/conditions.ts";
import { bootFrame, type FrameBoot } from "./boot.ts";
import { children, frontmost, rusage } from "./proc.ts";
import { finishRun } from "./report.ts";
import {
	cpuSeconds,
	fmt,
	type RoundLoad,
	type Row,
	SCENES,
	type Scene,
} from "./stats.ts";

const root = resolve(import.meta.dir, "../../..");
const publicDir = resolve(root, "examples/perf-probe/public");
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
	const at = argv.indexOf(`--${name}`);
	return at >= 0 && argv[at + 1] ? (argv[at + 1] as string) : fallback;
};
const ROUNDS = Number(flag("rounds", "3"));
const MS = Number(flag("ms", "3000"));
const OUT = flag("out", "");

const sleep = (ms: number): Promise<void> =>
	new Promise((done) => setTimeout(done, ms));

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log("frame: FAIL needs macOS/WebKit");
		return 1;
	}
	const frontBefore = frontmost();
	const childrenBefore = children();
	const startConditions = await snapshot();
	const hardDeadline = performance.now() + 100_000;
	const rows: Row[] = [];
	const rounds: RoundLoad[] = [];
	let boot: FrameBoot | undefined;
	let failure: string | null = null;
	try {
		boot = await bootFrame(publicDir);
		const { evaluate, webPid, gpuPid } = boot;
		console.log(
			`frame: webPid=${webPid} gpuPid=${gpuPid ?? "unavailable"} ` +
				`occlusion=${boot.occlusion} keepAwake=${boot.keepAwake} ${boot.info}`,
		);
		if (gpuPid === null)
			console.log(
				"frame: GPU row unavailable, no single new GPU process",
			);
		const mark = (pid: number | null): ReturnType<typeof rusage> =>
			pid === null ? undefined : rusage(pid);
		// A discarded pass per scene so JIT and caches do not land on whichever round runs first.
		for (const scene of SCENES) {
			await evaluate(
				`window.__frames.start(${JSON.stringify(scene)}, 700)`,
			);
			await sleep(820);
		}
		for (let round = 1; round <= ROUNDS; round += 1) {
			if (performance.now() > hardDeadline)
				throw new Error("hard deadline before a round");
			const conditionsBefore = await snapshot();
			const order: Scene[] = [
				...SCENES.slice(round - 1),
				...SCENES.slice(0, round - 1),
			];
			for (const scene of order) {
				const started = performance.now();
				const web0 = mark(webPid);
				const gpu0 = mark(gpuPid);
				const reply = JSON.parse(
					await evaluate(
						`window.__frames.start(${JSON.stringify(scene)}, ${MS})`,
					),
				) as { ok: boolean; webglReason?: string | null };
				if (reply.ok !== true) {
					console.log(
						`frame: ${scene} unavailable: ${reply.webglReason ?? "unknown"}`,
					);
					continue;
				}
				await sleep(MS + 140);
				const wall = Math.max(
					0.001,
					(performance.now() - started) / 1000,
				);
				const webCpu = cpuSeconds(web0, mark(webPid));
				const gpuCpu = cpuSeconds(gpu0, mark(gpuPid));
				const page = JSON.parse(
					await evaluate("window.__frames.last()"),
				) as Omit<Row, "scene" | "round" | "webCpu" | "gpuCpu">;
				const row: Row = {
					...page,
					scene,
					round,
					webCpu: webCpu === null ? null : webCpu / wall,
					gpuCpu: gpuCpu === null ? null : gpuCpu / wall,
				};
				rows.push(row);
				console.log(
					`frame r${round} ${scene.padEnd(10)} p50 ${fmt(row.frameP50Ms)} ` +
						`p95 ${fmt(row.frameP95Ms)} fps ${fmt(row.fps, 1)} frames ${row.frames} ` +
						`long ${row.longTasks} web ${fmt(row.webCpu, 3)} ` +
						`gpu ${fmt(row.gpuCpu, 3)} cpu/s`,
				);
				if (row.frames === 0)
					console.log(
						`frame: ${scene} r${round} drew zero frames, reported not trusted`,
					);
			}
			const conditionsAfter = await snapshot();
			const before = {
				load: conditionsBefore.load.one,
				bun: conditionsBefore.bunProcesses,
				pids: conditionsBefore.probePids.length,
			};
			const after = {
				load: conditionsAfter.load.one,
				bun: conditionsAfter.bunProcesses,
				pids: conditionsAfter.probePids.length,
			};
			rounds.push({ round, before, after });
			console.log(
				`frame load r${round} ${fmt(before.load)} -> ${fmt(after.load)} ` +
					`bun ${before.bun} -> ${after.bun}` +
					`${before.load > 2 || after.load > 2 ? " CONTAMINATED" : ""}`,
			);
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
	});
}

process.exitCode = await main();
