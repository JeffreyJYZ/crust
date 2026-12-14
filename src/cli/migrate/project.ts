/**
 * Project discovery entry points for `crust migrate --check`. Reads a target, never writes to it.
 * A bad target becomes `refused`, an ordinary project `not-electron`, and an Electron project the
 * bounded source set plus explicit notes for any subtree discovery could not resolve.
 */

import { readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { collect } from "./discovery.ts";

export type Verdict = "map" | "shim" | "rewrite";
export type Confidence = "high" | "medium" | "low";
export type Role = "main" | "preload" | "renderer";
/** backend = crust main-process API in main.ts; command = a bridge command, the only support case. */
export type TargetKind = "backend" | "command";

export interface Finding {
	file: string;
	line: number;
	snippet: string;
	electron: string;
	verdict: Verdict;
	reason: string;
	crust?: string;
	confidence: Confidence;
	target?: TargetKind;
}

export interface ScanResult {
	kind: "electron" | "not-electron" | "refused";
	refusal?: string;
	main?: string;
	findings: Finding[];
}

export interface Source {
	rel: string;
	text: string;
	role: Role;
}

export type Project =
	| { kind: "refused"; reason: string }
	| { kind: "not-electron" }
	| { kind: "electron"; mainRel: string; sources: Source[]; skipped: Finding[] };

export const REFUSALS = {
	noPackage: "no package.json",
	noMain: "no main in package.json",
	buildArtifact: "main resolves to a build artefact under dist/, out/ or .webpack/",
	alreadyCrust: "crust.config.ts already exists",
	noElectron: "no electron dependency and main does not import electron",
	mainMissing: "main file not found",
} as const;

const refused = (reason: string): Project => ({ kind: "refused", reason });

async function text(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch {
		return undefined;
	}
}

/** Channel counts behind framework IPC layers, so a shim finding can name what it cannot map. */
export interface Context {
	effectChannels: number;
	trpcProcedures: number;
	comlinkEndpoints: number;
	opaqueChannels: number;
}

function occurrences(text: string, pattern: RegExp): number {
	return [...text.matchAll(pattern)].length;
}

export function contextOf(sources: Source[]): Context {
	const all = sources.map((source) => source.text).join("\n");
	const effectChannels = occurrences(all, /\bRpc\s*\.\s*make\s*\(/g);
	const trpcProcedures = occurrences(all, /\.(?:query|mutation|subscription)\s*\(/g);
	const comlinkEndpoints = occurrences(all, /\bComlink\s*\.\s*(?:expose|wrap)\s*\(/g);
	return {
		effectChannels,
		trpcProcedures,
		comlinkEndpoints,
		opaqueChannels: effectChannels + trpcProcedures,
	};
}

export async function loadProject(dir: string): Promise<Project> {
	const pkgText = await text(join(dir, "package.json"));
	if (pkgText === undefined) return refused(REFUSALS.noPackage);
	let pkg: {
		main?: unknown;
		dependencies?: Record<string, unknown>;
		devDependencies?: Record<string, unknown>;
	};
	try {
		pkg = JSON.parse(pkgText) as typeof pkg;
	} catch {
		return refused(REFUSALS.noPackage);
	}
	if (typeof pkg.main !== "string" || pkg.main.trim() === "") return refused(REFUSALS.noMain);

	const mainRel = pkg.main.trim().replace(/\\/g, "/").replace(/^\.\//, "");
	if (/^(?:dist|out|\.webpack)\//.test(mainRel)) return refused(REFUSALS.buildArtifact);
	if ((await text(join(dir, "crust.config.ts"))) !== undefined)
		return refused(REFUSALS.alreadyCrust);

	const mainAbs = resolve(dir, mainRel);
	if (relative(dir, mainAbs).startsWith("..")) return refused(REFUSALS.mainMissing);
	const mainText = await text(mainAbs);
	if (mainText === undefined) return refused(REFUSALS.mainMissing);

	const names = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) });
	const hasElectron = names.includes("electron");
	const hasTooling = names.some((name) =>
		/^(?:electron-builder|electron-updater|electron-packager|@electron\/|@electron-forge\/)/.test(
			name,
		),
	);
	const importsElectron = /\bfrom\s*["']electron["']|\brequire\(\s*["']electron["']/.test(
		mainText,
	);
	if (!hasElectron && !importsElectron) {
		return hasTooling ? refused(REFUSALS.noElectron) : { kind: "not-electron" };
	}
	const found = await collect(dir, mainRel, mainText);
	return { kind: "electron", mainRel, ...found };
}
