/**
 * The post-fix sweep bundle: five WebKit sweep files, Metal's results file with its own `sweeps`
 * and `at`, and the two parity artifacts. Paths and I/O only; parsing lives in `sweep-sources.ts`
 * and the comparison in `sweep-verdict.ts`.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { record } from "./fields.ts";
import type { Json } from "./schema.ts";

export interface JsonFile {
	path: string;
	json: Json;
}

export interface BundlePaths {
	webkitSweeps: string[];
	webkitParity: string;
	metalResults: string;
	metalStats: string;
}

export interface Bundle {
	webkitSweeps: JsonFile[];
	webkitParity: JsonFile;
	metal: JsonFile;
	metalStats: JsonFile;
}

const repo = resolve(import.meta.dir, "../../..");
const perf = "docs/reviews/perf";

/** The post-fix sweep series, not the pre-fix `webkit-scene-cost.json`. */
export const DEFAULT_BUNDLE: BundlePaths = {
	webkitSweeps: [1, 2, 3, 4, 5].map((index) => `${perf}/webkit-scene-sweep-${index}.json`),
	webkitParity: `${perf}/webkit-scene-parity.json`,
	metalResults: "scripts/perf/gpu/metal/scene/results.json",
	metalStats: "scripts/perf/gpu/metal/scene/parity-batched-frame0.stats.json",
};

const readJson = async (path: string): Promise<JsonFile> => ({
	path,
	json: record(JSON.parse(await readFile(path, "utf8"))),
});

export async function loadBundle(paths: BundlePaths): Promise<Bundle> {
	const [webkitSweeps, webkitParity, metal, metalStats] = await Promise.all([
		Promise.all(paths.webkitSweeps.map(readJson)),
		readJson(paths.webkitParity),
		readJson(paths.metalResults),
		readJson(paths.metalStats),
	]);
	return { webkitSweeps, webkitParity, metal, metalStats };
}

/** Absolute paths for the default bundle, or the lines naming what is missing. */
export function resolveDefaultBundle(): BundlePaths | string[] {
	const missing: string[] = [];
	const absolute = {
		...DEFAULT_BUNDLE,
		webkitSweeps: DEFAULT_BUNDLE.webkitSweeps.map((path) => resolve(repo, path)),
		webkitParity: resolve(repo, DEFAULT_BUNDLE.webkitParity),
		metalResults: resolve(repo, DEFAULT_BUNDLE.metalResults),
		metalStats: resolve(repo, DEFAULT_BUNDLE.metalStats),
	};
	for (const path of [
		...DEFAULT_BUNDLE.webkitSweeps,
		DEFAULT_BUNDLE.webkitParity,
		DEFAULT_BUNDLE.metalResults,
		DEFAULT_BUNDLE.metalStats,
	]) {
		if (!existsSync(resolve(repo, path))) missing.push(`  ${path}`);
	}
	if (missing.length > 0) return ["compare: waiting for the sweep bundle. Missing:", ...missing];
	return absolute;
}

/** Resolve one of the bundle paths for display. */
export const shown = (path: string): string => relative(process.cwd(), path) || path;
