/** The sample shape and the sanity checks kept apart from the harness driver. */
import type { RunConditions } from "./conditions.ts";

export interface Occlusion {
	disabled: boolean;
	keepAwake: boolean;
	state: number;
	occluded: boolean | null;
}

export interface Distribution {
	n: number;
	p50: number | null;
	p95: number | null;
	max: number | null;
	min: number | null;
}

export interface InteractionRecord {
	label?: string;
	mode?: string;
	launchAnchors?: { readyAt: number | null; firstRafAt: number | null };
	launch?: { readyMs: number | null; firstFrameMs: number | null };
	captureControl?: Distribution;
	arms?: Record<string, Record<string, unknown>>;
	error?: string;
	final?: boolean;
	conditions?: RunConditions;
	occlusionDetection?: boolean;
	occlusion?: Occlusion;
	processStartMs?: number;
}

/** Hard failures only: a sample that drew nothing is never reported as a number. */
export function verify(record: InteractionRecord, mode: string): string[] {
	const bad: string[] = [];
	if (record.error) bad.push(`page error: ${record.error.slice(0, 120)}`);
	if (record.occlusion?.disabled !== true) bad.push("occlusion override missing");
	if (mode === "core") {
		const arms = record.arms ?? {};
		for (const [name, min] of [
			["keystroke", 50],
			["click", 50],
			["scroll", 1],
			["resize", 1],
		] as const) {
			const arm = arms[name] as
				| { painted?: Distribution; synthetic?: Distribution; frames?: number; steps?: number }
				| undefined;
			const n =
				name === "keystroke" ? (arm?.painted?.n ?? 0)
					: name === "click" ? (arm?.synthetic?.n ?? 0)
						: name === "scroll" ? (arm?.frames ?? 0)
							: (arm?.steps ?? 0);
			if (n < min) bad.push(`${name} only ${n}/${min}`);
		}
		const scroll = arms.scroll as { painted?: boolean; frames?: number } | undefined;
		if (scroll?.painted !== true || (scroll?.frames ?? 0) === 0) bad.push("scroll drew no paint");
	}
	if (mode === "windows") {
		const win = (record.arms ?? {}).windowOpen as
			| { firstRaf?: Distribution; captureOk?: Distribution }
			| undefined;
		if ((win?.firstRaf?.n ?? 0) === 0 && (win?.captureOk?.n ?? 0) === 0) {
			bad.push("no window-open samples");
		}
	}
	if (mode === "launch" && !Number.isFinite(record.launch?.readyMs)) bad.push("no launch anchor");
	return bad;
}

/** Attach the conditions every perf sample in this repo must carry. */
export function decorate(
	record: InteractionRecord,
	label: string,
	mode: string,
	start: unknown,
	end: unknown,
	runConditions: (start: never, end: never) => RunConditions,
	occlusion: Occlusion,
): void {
	Object.assign(record, {
		label,
		mode,
		processStartMs: record.processStartMs,
		conditions: runConditions(start as never, end as never),
		occlusionDetection: !occlusion.disabled,
		occlusion,
	});
}
