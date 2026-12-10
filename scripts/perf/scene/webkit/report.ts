/**
 * End of a scene run: kill what the run started, prove nothing leaked, write the JSON and print the
 * table. The frontmost app is printed before and after so the reader can see the probe never took
 * the owner's screen. A short settle wait here is a liveness check on dying processes, never a
 * measurement wait.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Conditions } from "../../../../src/cli/perf/conditions.ts";
import { alive, children, frontmost, kill } from "../../frame/proc.ts";
import type { SceneBoot } from "./boot.ts";
import type { LatencyResult } from "./latency.ts";
import type { ParityResult } from "./parity.ts";
import { label, printRow, type Row } from "./stats.ts";

export interface SceneReport {
	mode: string;
	failure: string | null;
	boot: SceneBoot | undefined;
	childrenBefore: number[];
	childrenAfter: number[];
	frontBefore: string;
	startConditions: Conditions;
	endConditions: Conditions;
	rows: Row[];
	latency: LatencyResult | null;
	parity: ParityResult | null;
	surface: { width: number; height: number } | null;
	out: string;
	spec: unknown;
}

async function settle(pids: number[]): Promise<void> {
	const until = performance.now() + 3000;
	while (performance.now() < until && pids.some((pid) => alive(pid)))
		await Bun.sleep(75);
}

export async function finishScene(input: SceneReport): Promise<number> {
	const webPid = input.boot?.webPid ?? 0;
	const gpuPid = input.boot?.gpuPid ?? null;
	const session = [webPid, gpuPid].filter(
		(pid): pid is number => pid !== null && pid > 0,
	);
	await settle(session);
	for (const pid of session) if (alive(pid)) kill(pid);
	await settle(session);
	const survivors = session.filter((pid) => alive(pid));
	const leaked = input.childrenAfter.filter(
		(pid) => !input.childrenBefore.includes(pid),
	);
	const frontAfter = frontmost();
	const backing = input.surface ?? { width: 3600, height: 2560 };
	const payload = {
		at: new Date().toISOString(),
		mode: input.mode,
		failure: input.failure,
		info: input.boot?.info ?? null,
		window: {
			width: Math.round(backing.width / 2),
			height: Math.round(backing.height / 2),
			scale: 2,
			backing: [backing.width, backing.height],
			x: -12000,
			y: -12000,
			ordered: "back",
		},
		pids: { web: webPid, gpu: gpuPid },
		occlusionDisabled: input.boot?.occlusion ?? false,
		occlusionState: input.boot?.occlusionState ?? -1,
		keepAwake: input.boot?.keepAwake ?? false,
		frontmost: { before: input.frontBefore, after: frontAfter },
		conditions: { start: input.startConditions, end: input.endConditions },
		rows: input.rows,
		latency: input.latency,
		parity: input.parity,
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
		console.log(`scene: wrote ${input.out}`);
	}
	for (const row of input.rows) printRow(row);
	console.log(
		`scene surface ${backing.width}x${backing.height} px ` +
			`(${Math.round(backing.width / 2)}x${Math.round(backing.height / 2)} points)`,
	);
	if (input.latency?.row)
		console.log(
			`scene latency p50 ${input.latency.row.p50} p95 ${input.latency.row.p95} ms ` +
				`n ${input.latency.row.samples} (${input.latency.row.label})`,
		);
	if (input.parity?.hash)
		console.log(
			`scene parity sha256 ${input.parity.hash} bytes ${input.parity.bytes} ` +
				`png ${input.parity.pngPath} ${input.parity.pngBytes ?? 0} bytes`,
		);
	if (input.rows.length > 0)
		console.log(
			`scene control order: ${input.rows.map((row) => label(row)).join(" < ")}`,
		);
	console.log(
		`scene: frontmost ${input.frontBefore} -> ${frontAfter} ` +
			`${input.frontBefore === frontAfter ? "UNCHANGED" : "CHANGED"}`,
	);
	const gateFail =
		survivors.length > 0 || leaked.length > 0 || input.failure !== null;
	console.log(
		`scene: gate survivors=${survivors.length} leaked=${leaked.length} ` +
			`${gateFail ? "FAIL" : "PASS"}`,
	);
	if (input.failure !== null) console.log(`scene: FAIL ${input.failure}`);
	return gateFail ? 1 : 0;
}
