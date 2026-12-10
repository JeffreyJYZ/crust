/**
 * End of a limit-probe run: kill everything the run started, prove nothing leaked, write the JSON
 * and print the per-axis table with its crossing point. Kept apart from the measurement loop so each
 * file has one responsibility.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Conditions } from "../../../src/cli/perf/conditions.ts";
import { alive, frontmost, kill } from "../frame/proc.ts";
import type { LimitBoot } from "./boot.ts";
import {
	type Axis,
	axisCurve,
	BUDGET_MS,
	crossing,
	fmt,
	printRow,
	type RoundLoad,
	type Row,
} from "./stats.ts";

const sleep = (ms: number): Promise<void> =>
	new Promise((done) => setTimeout(done, ms));

export interface RunReport {
	failure: string | null;
	boot: LimitBoot | undefined;
	childrenBefore: number[];
	childrenAfter: number[];
	frontBefore: string;
	startConditions: Conditions;
	endConditions: Conditions;
	rows: Row[];
	rounds: RoundLoad[];
	out: string;
	spec: unknown;
}

const AXES: Axis[] = ["geometry", "fill", "calls", "canvas2d"];

function printCurves(rows: Row[]): Record<string, number | null> {
	const crossings: Record<string, number | null> = {};
	for (const axis of AXES) {
		const curve = axisCurve(rows, axis);
		if (curve.length === 0) continue;
		const at = crossing(curve);
		crossings[axis] = at;
		console.log(
			`limit axis ${axis.padEnd(9)} ${curve
				.map((p) => `${p.value}:${fmt(p.cost, 1)}`)
				.join(
					" ",
				)}  crossing ${at === null ? `beyond ${curve[curve.length - 1]?.value}` : at} ` +
				`(${BUDGET_MS} ms)`,
		);
	}
	return crossings;
}

export async function finishRun(input: RunReport): Promise<number> {
	const webPid = input.boot?.webPid ?? 0;
	const gpuPid = input.boot?.gpuPid ?? null;
	const settleBy = performance.now() + 3000;
	while (
		performance.now() < settleBy &&
		((webPid > 0 && alive(webPid)) ||
			(gpuPid !== null && gpuPid > 0 && alive(gpuPid)))
	)
		await sleep(100);
	for (const pid of [webPid, gpuPid] as const) {
		if (pid !== null && pid > 0 && alive(pid)) kill(pid);
	}
	await sleep(300);
	const survivors = ([webPid, gpuPid] as const).filter(
		(pid): pid is number => pid !== null && pid > 0 && alive(pid),
	);
	const leaked = input.childrenAfter.filter(
		(pid) => !input.childrenBefore.includes(pid),
	);
	const frontAfter = frontmost();
	const crossings = printCurves(input.rows);
	const payload = {
		at: new Date().toISOString(),
		failure: input.failure,
		info: input.boot?.info ?? null,
		window: {
			width: 1800,
			height: 1280,
			scale: 2,
			backing: [3600, 2560],
			x: -12000,
			y: -12000,
			ordered: "back",
		},
		pids: { web: webPid, gpu: gpuPid },
		occlusionDisabled: input.boot?.occlusion ?? false,
		occlusionState: input.boot?.occlusionState ?? -1,
		keepAwake: input.boot?.keepAwake ?? false,
		frontmost: { before: input.frontBefore, after: frontAfter },
		conditions: {
			start: input.startConditions,
			end: input.endConditions,
			rounds: input.rounds,
		},
		crossings,
		rows: input.rows,
		spec: input.spec,
		processGate: {
			childrenBefore: input.childrenBefore.length,
			childrenAfter: input.childrenAfter.length,
			leaked,
			survivors,
		},
	};
	if (input.out !== "") {
		await mkdir(dirname(input.out), { recursive: true });
		await writeFile(
			input.out,
			`${JSON.stringify(payload, null, 2)}\n`,
			"utf8",
		);
		console.log(`limit: wrote ${input.out}`);
	}
	for (const row of input.rows) printRow(row);
	console.log(
		`limit: frontmost ${input.frontBefore} -> ${frontAfter} ` +
			`${input.frontBefore === frontAfter ? "UNCHANGED" : "CHANGED"}`,
	);
	const gateFail =
		survivors.length > 0 || leaked.length > 0 || input.failure !== null;
	console.log(
		`limit: gate survivors=${survivors.length} leaked=${leaked.length} ` +
			`${gateFail ? "FAIL" : "PASS"}`,
	);
	if (input.failure !== null) console.log(`limit: FAIL ${input.failure}`);
	return gateFail ? 1 : 0;
}
