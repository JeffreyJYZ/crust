// Curve arithmetic for the limit ramps: per-config aggregation, crossing and ceiling.
export type Axis = "a" | "b" | "c" | "z";
export const AXES: Axis[] = ["a", "b", "c", "z"];
export const BUDGET_MS = 16.7;

export type ConfigSample = {
	axis: Axis;
	config: number;
	frames: number;
	encodeP50Ms: number;
	encodeP95Ms: number;
	waitP50Ms: number;
	wallP50Ms: number;
	wallP95Ms: number;
	gpuP50Ms: number;
	gpuP95Ms: number;
	impliedFps: number;
	error?: string;
	load: number;
};

export type Row = {
	config: number;
	runs: number;
	encodeP50Ms: number;
	encodeP95Ms: number;
	waitP50Ms: number;
	wallP50Ms: number;
	wallP95Ms: number;
	gpuP50Ms: number;
	gpuP95Ms: number;
	impliedFps: number;
	error?: string;
};

export type Curve = {
	configs: number[];
	rows: Row[];
	crossing: {
		before: number;
		after: number;
		wallBeforeMs: number;
		wallAfterMs: number;
	} | null;
	ceiling: {
		config: number;
		wallP50Ms: number;
		gpuP50Ms: number;
		impliedFps: number;
	} | null;
	firstFailure: { config: number; error: string } | null;
};

export const pct = (values: number[], q: number): number => {
	const sorted = values
		.filter((v) => Number.isFinite(v) && v >= 0)
		.sort((a, b) => a - b);
	if (sorted.length === 0) return Number.NaN;
	return (
		sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ??
		Number.NaN
	);
};

export const r3 = (value: number): number => Math.round(value * 1000) / 1000;

export function buildCurves(samples: ConfigSample[]): Record<string, Curve> {
	const curves: Record<string, Curve> = {};
	for (const axis of AXES) {
		const mine = samples.filter((s) => s.axis === axis);
		const configs = [...new Set(mine.map((s) => s.config))].sort(
			(a, b) => a - b,
		);
		const rows: Row[] = configs.map((config) => {
			const at = mine.filter((s) => s.config === config);
			const ok = at.filter((s) => !s.error && s.frames > 0);
			const med = (key: keyof ConfigSample) =>
				r3(
					pct(
						ok.map((s) => Number(s[key])),
						0.5,
					),
				);
			const high = (key: keyof ConfigSample) =>
				r3(
					pct(
						ok.map((s) => Number(s[key])),
						0.95,
					),
				);
			const failed = at.find((s) => s.error);
			return {
				config,
				runs: ok.length,
				encodeP50Ms: med("encodeP50Ms"),
				encodeP95Ms: high("encodeP95Ms"),
				waitP50Ms: med("waitP50Ms"),
				wallP50Ms: med("wallP50Ms"),
				wallP95Ms: high("wallP95Ms"),
				gpuP50Ms: med("gpuP50Ms"),
				gpuP95Ms: high("gpuP95Ms"),
				impliedFps: med("impliedFps"),
				error: failed?.error,
			};
		});
		let crossing: Curve["crossing"] = null;
		for (let i = 1; i < rows.length; i++) {
			const prev = rows[i - 1];
			const cur = rows[i];
			if (!prev || !cur) continue;
			if (
				prev.wallP50Ms <= BUDGET_MS &&
				(cur.wallP50Ms > BUDGET_MS || cur.error)
			) {
				crossing = {
					before: prev.config,
					after: cur.config,
					wallBeforeMs: prev.wallP50Ms,
					wallAfterMs: cur.wallP50Ms,
				};
				break;
			}
		}
		const measured = rows.filter(
			(r) => !r.error && Number.isFinite(r.wallP50Ms),
		);
		const last = measured[measured.length - 1];
		const failed = rows.find((r) => r.error);
		curves[axis] = {
			configs,
			rows,
			crossing,
			ceiling: last
				? {
						config: last.config,
						wallP50Ms: last.wallP50Ms,
						gpuP50Ms: last.gpuP50Ms,
						impliedFps: last.impliedFps,
					}
				: null,
			firstFailure: failed
				? { config: failed.config, error: String(failed.error) }
				: null,
		};
	}
	return curves;
}

export function describe(curves: Record<string, Curve>): void {
	for (const axis of AXES) {
		const c = curves[axis];
		if (!c) continue;
		const cross = c.crossing
			? `${c.crossing.before} → ${c.crossing.after} (${c.crossing.wallBeforeMs} → ${c.crossing.wallAfterMs} ms)`
			: "none";
		console.log(
			`axis ${axis}: crossing ${cross} | ceiling ${c.ceiling?.config} @ ` +
				`${c.ceiling?.wallP50Ms} ms (${c.ceiling?.impliedFps} fps) | ` +
				`first failure ${c.firstFailure ? `${c.firstFailure.config}: ${c.firstFailure.error}` : "none"}`,
		);
	}
}
