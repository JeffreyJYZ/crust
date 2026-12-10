/**
 * Latency and paced modes. Both are about frames rather than raw work, so both use the page's rAF
 * loop and report through the same result channel. `latency` measures a synthetic pointerdown
 * handler's timestamp to the start of the next rAF callback, which is handler-to-frame-start, not
 * OS input to photon; `paced` reports observed frame intervals and is refused unless the owner has
 * approved a window on his screen.
 */
import type { SceneBoot } from "./boot.ts";

export interface LatencyRow {
	samples: number;
	p50: number | null;
	p95: number | null;
	max: number | null;
	label: string;
	visibility: string;
}

export interface LatencyResult {
	row: LatencyRow | null;
	failure: string | null;
}

export interface PacedRow {
	frames: number;
	intervalP50: number | null;
	intervalP95: number | null;
	intervalMax: number | null;
	droppedOver33: number;
	jankOver2x: number;
	visibility: string;
}

export interface PacedResult {
	row: PacedRow | null;
	failure: string | null;
}

async function waitRow(
	boot: SceneBoot,
	script: string,
	deadlineMs: number,
): Promise<{ row: Record<string, unknown>; failure: string | null }> {
	const expected = boot.results().length + 1;
	const reply = JSON.parse(await boot.evaluate(script)) as {
		ok: boolean;
		reason?: string;
	};
	if (reply.ok !== true)
		return { row: {}, failure: reply.reason ?? "refused" };
	const incoming = (await boot.waitFor(expected, deadlineMs)) as {
		mode: string;
		row: Record<string, unknown>;
	}[];
	const body = incoming[incoming.length - 1];
	if (body === undefined) return { row: {}, failure: "no result body" };
	return { row: body.row, failure: null };
}

export async function runLatency(
	boot: SceneBoot,
	samples: number,
	deadlineMs: number,
): Promise<LatencyResult> {
	const { row, failure } = await waitRow(
		boot,
		`window.__scene.latency(${samples})`,
		deadlineMs,
	);
	if (failure !== null) return { row: null, failure };
	return { row: row as unknown as LatencyRow, failure: null };
}

export async function runPaced(
	boot: SceneBoot,
	frames: number,
	deadlineMs: number,
): Promise<PacedResult> {
	const { row, failure } = await waitRow(
		boot,
		`window.__scene.paced(${frames})`,
		deadlineMs,
	);
	if (failure !== null) return { row: null, failure };
	return { row: row as unknown as PacedRow, failure: null };
}
