/**
 * End of a frame-attribution run: kill everything the run started, prove nothing leaked, write the
 * JSON and print the table. Kept apart from the sampler so the measurement loop and the safety gate
 * each read as one responsibility.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Conditions } from "../../../src/cli/perf/conditions.ts";
import type { FrameBoot } from "./boot.ts";
import { alive, frontmost, kill } from "./proc.ts";
import { printSummary, type RoundLoad, type Row } from "./stats.ts";

const sleep = (ms: number): Promise<void> =>
	new Promise((done) => setTimeout(done, ms));

export interface RunReport {
	failure: string | null;
	boot: FrameBoot | undefined;
	childrenBefore: number[];
	childrenAfter: number[];
	frontBefore: string;
	startConditions: Conditions;
	endConditions: Conditions;
	rows: Row[];
	rounds: RoundLoad[];
	out: string;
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
	const payload = {
		at: new Date().toISOString(),
		failure: input.failure,
		info: input.boot?.info ?? null,
		window: {
			width: 900,
			height: 640,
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
		rows: input.rows,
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
		console.log(`frame: wrote ${input.out}`);
	}
	console.log(
		`frame: frontmost ${input.frontBefore} -> ${frontAfter} ` +
			`${input.frontBefore === frontAfter ? "UNCHANGED" : "CHANGED"}`,
	);
	printSummary(input.rows);
	const gateFail =
		survivors.length > 0 || leaked.length > 0 || input.failure !== null;
	console.log(
		`frame: gate survivors=${survivors.length} leaked=${leaked.length} ` +
			`${gateFail ? "FAIL" : "PASS"}`,
	);
	if (input.failure !== null) console.log(`frame: FAIL ${input.failure}`);
	return gateFail ? 1 : 0;
}
