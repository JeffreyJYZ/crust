/**
 * Confounds that survive the comparison. Each line states the fact and the direction it favours,
 * because "a confound exists" is useless without knowing which stack it flatters.
 */
import type { SceneResult } from "./schema.ts";

const f = (value: number | null): string => (value === null ? "n/a" : value.toFixed(2));

const variantMap = (results: readonly SceneResult[], name: string) =>
	results.map((result) => ({
		stack: result.stack,
		variant: result.variants.find((v) => v.name.toLowerCase() === name),
	}));

export function confoundLines(results: readonly SceneResult[]): string[] {
	const lines: string[] = [];

	const load = results.map((result) => ({
		stack: result.stack,
		start: result.loadStart,
		end: result.loadEnd,
		peak:
			result.loadStart === null || result.loadEnd === null
				? Number.NaN
				: Math.max(result.loadStart, result.loadEnd),
	}));
	const starts = load.map((entry) => entry.start);
	const ends = load.map((entry) => entry.end);
	const finite = starts.every((value) => value !== null) && ends.every((value) => value !== null);
	const drift = finite
		? Math.max(
				...starts.map((value) => Math.abs((value as number) - (starts[0] as number))),
				...ends.map((value) => Math.abs((value as number) - (ends[0] as number))),
			)
		: Number.NaN;
	const quietest = load
		.filter((entry) => Number.isFinite(entry.peak))
		.sort((a, b) => a.peak - b.peak)[0];
	lines.push(
		`Load: ${load.map((e) => `${e.stack} ${f(e.start)}/${f(e.end)}`).join(", ")};` +
			` drift ${Number.isFinite(drift) ? drift.toFixed(2) : "n/a"}` +
			`${quietest === undefined ? "" : `; direction: favours ${quietest.stack}, measured quieter`}`,
	);
	const contaminated = results.filter((result) => result.contaminated).map((r) => r.stack);
	if (contaminated.length === results.length && results.length > 0) {
		lines.push(
			`Contaminated rounds (>2.0 load): ${contaminated.join(", ")}; direction: none, every` +
				" reported number was measured on a loaded machine, so any ranking here is provisional",
		);
	} else if (contaminated.length > 0) {
		lines.push(
			`Contaminated rounds (>2.0 load): ${contaminated.join(", ")}; direction: favours the` +
				" other stack, so treat any win over it as unproven",
		);
	}

	const coarse = results.filter((result) => {
		const measured = result.variants.map((v) => v.p50).filter((p) => p !== null);
		return measured.length > 0 && measured.every((p) => Number.isInteger(p));
	});
	if (coarse.length > 0 && coarse.length < results.length) {
		lines.push(
			`Clock resolution: ${coarse.map((r) => r.stack).join(", ")} report whole-millisecond` +
				" costs; direction: favours the finer clock, because a 1 ms quantum is most of these p50s",
		);
	}

	for (const name of ["batched", "unbatched"]) {
		const entries = variantMap(results, name).filter((entry) => entry.variant !== undefined);
		const values = entries.map((entry) => entry.variant?.halfFloat);
		if (values.length < 2 || new Set(values).size === 1) continue;
		const half = entries.filter((entry) => entry.variant?.halfFloat === true);
		lines.push(
			`Half-float fallback: ${entries
				.map(
					(e) =>
						`${e.stack} ${e.variant?.halfFloat === true ? "rgba16Float" : "RGBA8 fallback"}`,
				)
				.join(", ")} on ${entries[0]?.variant?.name};` +
				` direction: favours ${half.length > 0 ? half.map((e) => e.stack).join("/") : "neither"}` +
				" (half-float bloom targets are smaller and cheaper than RGBA8 on the same pass count)",
		);
	}

	for (const name of ["batched", "unbatched"]) {
		const entries = variantMap(results, name).filter(
			(entry) => entry.variant?.drawCalls !== null && entry.variant?.drawCalls !== undefined,
		);
		if (entries.length < 2) continue;
		const draws = entries.map((entry) => Number(entry.variant?.drawCalls));
		if (new Set(draws).size === 1) continue;
		const fewest = entries[draws.indexOf(Math.min(...draws))];
		lines.push(
			`Draw calls on ${name}: ${entries.map((e) => `${e.stack} ${e.variant?.drawCalls}`).join(", ")};` +
				` direction: favours ${fewest?.stack ?? "the stack with fewer"}, fewer submissions`,
		);
	}

	const field = (label: string, values: readonly (string | null)[], why: string): void => {
		if (values.length < 2 || new Set(values).size === 1) return;
		lines.push(
			`${label}: ${results.map((r, i) => `${r.stack} ${values[i] ?? "unstated"}`).join(", ")};` +
				` direction: ${why}`,
		);
	};
	field(
		"Frame-0 readback path",
		results.map((result) => result.readbackKind),
		"not a timing effect, but a different readback proves a different surface",
	);
	field(
		"Completion method",
		results.map((result) => result.completion),
		"favours the cheaper sync: a drawable wait prices the display, a private texture does not",
	);
	const latencyKinds = results.map((result) => result.latencyKind);
	if (new Set(latencyKinds).size > 1) {
		lines.push(
			`Latency definition: ${results.map((r) => `${r.stack} ${r.latencyKind ?? "unstated"}`).join(", ")};` +
				" direction: not comparable, different spans, so the latency column is excluded from any ranking",
		);
	}

	const frameCounts = results.flatMap((result) =>
		result.variants.map((v) => ({ stack: result.stack, frames: v.frames })),
	);
	if (frameCounts.length > 1) {
		const counts = new Set(frameCounts.map((entry) => entry.frames));
		if (counts.size > 1) {
			lines.push(
				`Sample counts: ${frameCounts
					.map((e) => `${e.stack}/${e.frames === null ? "n/a" : String(e.frames)}`)
					.join(", ")};` +
					" direction: none on the level, but a shorter run narrows the tail and can hide p99",
			);
		}
	}

	lines.push(
		"Batch difference: `unbatched` differs from `batched` only in 2000 separate sprite draws, so" +
			" a batched/unbatched gap prices submission, not pixels; direction: favours `batched`.",
	);
	return lines;
}
