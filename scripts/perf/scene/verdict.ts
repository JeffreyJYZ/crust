#!/usr/bin/env bun
/**
 * The comparison itself: parity first, then one table, then the realistic reading and the
 * confounds. A mismatch is void, never a ranking; a missing field is a refusal, never a zero.
 * The command that runs this is `compare.ts`.
 */
import { relative } from "node:path";
import { confoundLines } from "./confounds.ts";
import { decodePixels, loadReadback, parityVerdict, TOLERANCE } from "./parity.ts";
import { loadSceneFile } from "./read.ts";
import type { FrameReadback, SceneResult } from "./schema.ts";
import { realisticReading, renderTable } from "./table.ts";

export interface CompareOutcome {
	code: number;
	lines: string[];
}

const TOLERANCE_NOTE = `levels of 255, tolerance ${TOLERANCE}`;

const missingLines = (result: SceneResult): string[] => {
	const lines = result.missing.map((field) => `  ${result.stack}: ${field}`);
	for (const variant of result.variants) {
		for (const field of variant.missing)
			lines.push(`  ${result.stack}/${variant.name}: ${field}`);
	}
	return lines;
};

/** Decode both readbacks into comparable pixels, or throw with a reason the report can print. */
async function pixelsOf(
	webkit: SceneResult,
	metal: SceneResult,
): Promise<{ a: ReturnType<typeof decodePixels>; b: ReturnType<typeof decodePixels> }> {
	const aRb = webkit.parity as FrameReadback;
	const bRb = metal.parity as FrameReadback;
	const [aBytes, bBytes] = await Promise.all([
		loadReadback(aRb, webkit.file),
		loadReadback(bRb, metal.file),
	]);
	return { a: decodePixels(aBytes, aRb), b: decodePixels(bBytes, bRb) };
}

/** Read both canonical files and produce the report lines; never throws on a bad input pair. */
export async function compareScene(webkitPath: string, metalPath: string): Promise<CompareOutcome> {
	let results: [SceneResult, SceneResult];
	try {
		results = await Promise.all([loadSceneFile(webkitPath), loadSceneFile(metalPath)]);
	} catch (error) {
		return {
			code: 1,
			lines: [
				`compare: webkit ${webkitPath}`,
				`compare: metal  ${metalPath}`,
				`compare: FAIL cannot read a result file: ${String(error)}`,
			],
		};
	}
	return compareResults(results);
}

/** The comparison proper, once both stacks are normalised. */
export async function compareResults(results: [SceneResult, SceneResult]): Promise<CompareOutcome> {
	const shown = (path: string): string => relative(process.cwd(), path) || path;
	const lines: string[] = [
		`compare: webkit ${shown(results[0].file)}`,
		`compare: metal  ${shown(results[1].file)}`,
	];
	const [webkit, metal] = results;

	const missing = results.flatMap(missingLines);
	if (missing.length > 0) {
		return {
			code: 1,
			lines: [
				...lines,
				"compare: REFUSE required fields are missing; nothing is ranked:",
				...missing,
			],
		};
	}

	const absent = results.filter((result) => result.parity === null).map((result) => result.stack);
	if (absent.length > 0) {
		return {
			code: 2,
			lines: [
				...lines,
				`compare: VOID no frame-0 readback from ${absent.join(", ")}; the images cannot be`,
				"  compared, so the run is void and no ranking follows.",
			],
		};
	}

	let pixels: Awaited<ReturnType<typeof pixelsOf>>;
	try {
		pixels = await pixelsOf(webkit, metal);
	} catch (error) {
		return { code: 2, lines: [...lines, `compare: VOID readback unusable: ${String(error)}`] };
	}

	const verdict = parityVerdict(
		pixels.a,
		(webkit.parity as FrameReadback).sha256,
		pixels.b,
		(metal.parity as FrameReadback).sha256,
	);
	const recorded = verdict.recordedMatch ? "matches" : "MISMATCH";
	const mean = Number.isFinite(verdict.meanAbsDiff) ? verdict.meanAbsDiff.toFixed(3) : "n/a";
	lines.push(
		`parity: webkit sha256 ${verdict.aSha256} (recorded ${recorded})`,
		`parity: metal  sha256 ${verdict.bSha256} (recorded ${recorded})`,
		`parity: mean absolute difference ${mean} ${TOLERANCE_NOTE}`,
	);
	if (!verdict.sameImage) {
		return {
			code: 2,
			lines: [
				...lines,
				`compare: VOID ${verdict.reason}. The two scenes are not the same image, so the`,
				"  comparison is void and nothing below would be a stack comparison. Fix the scene first.",
			],
		};
	}
	lines.push(`compare: SAME IMAGE (${verdict.reason}); the table is rankable.`, "");

	lines.push("One table, both stacks, both variants:", ...renderTable(results), "");
	lines.push("Realistic game reading:", ...realisticReading(results), "");
	lines.push("Confounds that survive:", ...confoundLines(results).map((line) => `- ${line}`), "");
	lines.push(
		"Caveat: cost is measured offscreen with forced completion, so cost-to-fps is a ceiling,",
		"  and `paced` (a real 60 Hz clock) was not part of this comparison.",
	);
	return { code: 0, lines };
}
