/**
 * The cost measurement loop: one config at a time, controls first, each config a single in-page run
 * of exactly `frames` forced-completion frames. CPU per second for the WebContent and WebKit GPU
 * processes is read from cumulative `proc_pid_rusage` around each config's wall window, so a row
 * names which side saturated rather than implying it.
 */
import { rusage } from "../../frame/proc.ts";
import type { SceneBoot } from "./boot.ts";
import { cpuPerSecond, type Kind, type PageRow, type Row } from "./stats.ts";

export interface Cfg {
	kind: Kind;
	count: number;
	frames: number;
	warm: number;
}

export const CONFIGS: Cfg[] = [
	{ kind: "clear", count: 0, frames: 600, warm: 0 },
	{ kind: "quad", count: 0, frames: 600, warm: 0 },
	{ kind: "batched", count: 500, frames: 600, warm: 20 },
	{ kind: "batched", count: 1000, frames: 600, warm: 20 },
	{ kind: "batched", count: 2000, frames: 600, warm: 20 },
	// The sprite ramp continues past the spec's 2000 so the count axis is measurable above the
	// 1 ms clock quantum, which hides 500 against 1000 on this surface.
	{ kind: "batched", count: 8000, frames: 600, warm: 20 },
	{ kind: "batched", count: 32000, frames: 600, warm: 20 },
	{ kind: "unbatched", count: 2000, frames: 600, warm: 20 },
];

/** Controls plus both content variants, for a surface other than the 3600x2560 reference. */
export function screenConfigs(frames: number): Cfg[] {
	return [
		{ kind: "clear", count: 0, frames, warm: 0 },
		{ kind: "quad", count: 0, frames, warm: 0 },
		{ kind: "batched", count: 2000, frames, warm: 20 },
		{ kind: "unbatched", count: 2000, frames, warm: 20 },
	];
}

export interface CostResult {
	rows: Row[];
	failure: string | null;
}

export async function runCost(
	boot: SceneBoot,
	configs: Cfg[],
	deadlineMs: number,
): Promise<CostResult> {
	const rows: Row[] = [];
	const { evaluate, webPid, gpuPid } = boot;
	for (const cfg of configs) {
		const expected = boot.results().length + 1;
		const web0 = rusage(webPid);
		const gpu0 = gpuPid === null ? undefined : rusage(gpuPid);
		const started = performance.now();
		const reply = JSON.parse(
			await evaluate(`window.__scene.cost(${JSON.stringify(cfg)})`),
		) as { ok: boolean; reason?: string };
		if (reply.ok !== true) {
			return { rows, failure: `${cfg.kind}: ${reply.reason ?? "refused"}` };
		}
		const incoming = (await boot.waitFor(expected, deadlineMs)) as {
			mode: string;
			row: PageRow;
		}[];
		const body = incoming[incoming.length - 1];
		if (body === undefined)
			return { rows, failure: `${cfg.kind}: no result body` };
		if (body.mode !== "cost")
			return { rows, failure: `${cfg.kind}: unexpected result ${body.mode}` };
		const elapsedMs = performance.now() - started;
		const seconds = Math.max(0.001, elapsedMs / 1000);
		rows.push({
			...body.row,
			elapsedMs,
			webCpu: cpuPerSecond(web0, rusage(webPid), seconds),
			gpuCpu:
				gpuPid === null ? null : cpuPerSecond(gpu0, rusage(gpuPid), seconds),
		});
	}
	return { rows, failure: null };
}
