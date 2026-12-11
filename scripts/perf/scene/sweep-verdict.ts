/**
 * The sweep comparison: parity first, then freshness, then medians per size with their
 * between-sweep spread. Pre-fix artifacts are named and excluded, never ranked; the 9.2 MP pair is
 * out of scope by construction because only the two re-measured sizes are parsed.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type Bundle, type BundlePaths, loadBundle, shown } from "./bundle.ts";
import { iso, METAL_FIX_AT, staleReason } from "./hold.ts";
import { decodePixels, loadReadback, parityVerdict } from "./parity.ts";
import { record } from "./fields.ts";
import type { FrameReadback } from "./schema.ts";
import { parseMetalSweeps, parseWebkitSweep, type SweepSample } from "./sweep-sources.ts";
import { renderSweepTable, summarize, verdictLines } from "./sweep-table.ts";

export interface SweepOutcome {
	code: number;
	lines: string[];
}

const tmp = process.env.TMPDIR ?? "/tmp";

const readbackOf = (json: unknown, hashKey: string): FrameReadback | null => {
	const info = record(json);
	const hash = typeof info[hashKey] === "string" ? (info[hashKey] as string) : null;
	const width = typeof info.width === "number" ? info.width : null;
	const height = typeof info.height === "number" ? info.height : null;
	if (hash === null || width === null || height === null) return null;
	return { sha256: hash, width, height, format: "raw" };
};

const webkitRaw = (): string | null => {
	const candidates = [
		`${tmp}/crust-scene-frame0.rgba`,
		`${tmp}/crust-scene/crust-scene-frame0.rgba`,
	];
	return candidates.find((path) => existsSync(path)) ?? null;
};

interface ParityResult {
	code: number;
	lines: string[];
}

async function paritySection(bundle: Bundle): Promise<ParityResult> {
	const webkitParity = record(bundle.webkitParity.json.parity);
	const metalParity = record(bundle.metal.json.parity);
	const webkitRb = readbackOf(webkitParity, "hash");
	const metalRb = readbackOf(metalParity, "sha256");
	const lines = [
		`parity: webkit ${webkitParity.hash ?? "unknown"}`,
		`parity: metal  ${metalParity.sha256 ?? "unknown"}`,
	];
	if (webkitRb === null || metalRb === null) {
		return {
			code: 2,
			lines: [...lines, "compare: VOID no post-fix frame-0 readback; parity undecided"],
		};
	}
	const raw = webkitRaw();
	if (raw === null) {
		return {
			code: 2,
			lines: [...lines, "compare: VOID the WebKit raw frame is absent; parity undecided"],
		};
	}
	const aRb: FrameReadback = { ...webkitRb, path: raw };
	const bRb: FrameReadback = { ...metalRb, path: String(metalParity.path) };
	try {
		const [aBytes, bBytes] = await Promise.all([
			loadReadback(aRb, bundle.webkitParity.path),
			loadReadback(bRb, bundle.metal.path),
		]);
		const verdict = parityVerdict(
			decodePixels(aBytes, aRb),
			aRb.sha256,
			decodePixels(bBytes, bRb),
			bRb.sha256,
		);
		lines.push(
			`parity: mean absolute difference ${verdict.meanAbsDiff.toFixed(3)} levels of 255, tolerance 2`,
		);
		if (!verdict.sameImage) {
			return {
				code: 2,
				lines: [...lines, `compare: VOID ${verdict.reason}; no ranking follows`],
			};
		}
		const webkitAt = Date.parse(String(bundle.webkitParity.json.at));
		const metalAt = Date.parse(String(bundle.metal.json.at));
		const stale = staleReason(webkitAt, "the WebKit parity run");
		if (stale !== null) return { code: 2, lines: [...lines, `compare: VOID ${stale}`] };
		lines.push(`compare: SAME IMAGE at ${iso(webkitAt)} WebKit / ${iso(metalAt)} Metal`);
		const metalStale = staleReason(metalAt, "the Metal results file");
		if (metalStale !== null)
			return { code: 2, lines: [...lines, `compare: VOID ${metalStale}`] };
		return { code: 0, lines };
	} catch (error) {
		return { code: 2, lines: [...lines, `compare: VOID readback unusable: ${String(error)}`] };
	}
}

const fresh = (at: number | null): boolean =>
	at !== null && Number.isFinite(at) && at >= METAL_FIX_AT;

export async function compareSweepBundle(paths: BundlePaths): Promise<SweepOutcome> {
	let bundle: Bundle;
	try {
		bundle = await loadBundle(paths);
	} catch (error) {
		return { code: 1, lines: [`compare: FAIL cannot read the sweep bundle: ${String(error)}`] };
	}
	const lines: string[] = [
		`compare: webkit ${bundle.webkitSweeps.length} sweep files (${shown(bundle.webkitSweeps[0]?.path ?? "")} …)`,
		`compare: metal  ${shown(bundle.metal.path)}`,
	];
	const parity = await paritySection(bundle);
	lines.push(...parity.lines);
	if (parity.code !== 0) return { code: parity.code, lines };

	const samples: SweepSample[] = [];
	const excluded: string[] = [];
	for (const file of bundle.webkitSweeps) {
		const at = Date.parse(String(file.json.at));
		const reason = staleReason(
			Number.isFinite(at) ? at : null,
			`WebKit sweep ${shown(file.path)}`,
		);
		if (reason !== null) {
			excluded.push(reason);
			continue;
		}
		samples.push(...parseWebkitSweep(file.json).filter((sample) => fresh(sample.at)));
	}
	const metalSamples = parseMetalSweeps(bundle.metal.json);
	for (const sample of metalSamples) if (fresh(sample.at)) samples.push(sample);
	for (const sweep of (Array.isArray(bundle.metal.json.sweeps)
		? bundle.metal.json.sweeps
		: []
	).map(record)) {
		const at = Date.parse(String(sweep.startedAt));
		const reason = staleReason(
			Number.isFinite(at) ? at : null,
			`Metal sweep ${sweep.index ?? "?"}`,
		);
		if (reason !== null) excluded.push(reason);
	}
	if (excluded.length > 0) {
		lines.push("Excluded as pre-fix (not ranked):", ...excluded.map((reason) => `  ${reason}`));
	}
	const rows = summarize(samples);
	if (rows.length === 0) {
		return {
			code: 2,
			lines: [...lines, "compare: VOID no post-fix sweep medians; nothing is ranked"],
		};
	}
	lines.push(
		"",
		"Medians per size, with each stack's between-sweep spread:",
		...renderSweepTable(rows),
		"",
	);
	lines.push(
		"Per-size verdict (only where the spreads do not overlap):",
		...verdictLines(rows),
		"",
	);
	lines.push(
		"Scope: 1800x1200 and 2560x1664 only. The 9.2 MP 3600x2560 rows predate the fixes and are excluded.",
		"Spread is max minus min across that stack's sweeps; a median inside the other stack's spread is not a win.",
		"WebKit's cost clock is 1 ms and its fence floor ~1 ms, so a band gap below 1 ms is inside the",
		"  instrument, not proof of a faster frame; read it as direction, not margin.",
		"Cost is forced-completion offscreen, so these are ceilings, not presented frame rates.",
	);
	return { code: 0, lines };
}
