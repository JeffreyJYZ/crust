/**
 * `crust migrate --check` classification core: read an Electron project, never write to it or run
 * it, and return one finding per call site with a confidence the caller can print.
 */

import type { Finding } from "./project.ts";
import { type ScanResult, contextOf, loadProject } from "./project.ts";
import { classifyLine } from "./rules.ts";

const RANK: Record<Finding["verdict"], number> = { map: 3, rewrite: 2, shim: 1 };
const CONFIDENCE: Record<Finding["confidence"], number> = { high: 3, medium: 2, low: 1 };

/** The symbol a row is about: the last segment, so a discovery shim `loadURL` and a map `BrowserWindow.loadURL` are one symbol. */
const symbol = (finding: Finding): string => finding.electron.split(".").at(-1) ?? finding.electron;

/**
 * One row per call. A single call can emit two verdicts (a discovery shim beside a map), and
 * two rows for one symbol leave the reader no way to tell which to act on. The most specific
 * wins: an exact mapping, then a definite required change, then a shim whose whole point is that
 * nothing was decided; confidence breaks a tie, then emission order. Different symbols on one
 * line are different calls and both stay.
 */
export function onePerSite(findings: Finding[]): Finding[] {
	const sites = new Map<string, Finding>();
	for (const finding of findings) {
		const key = `${finding.file}:${finding.line}:${symbol(finding)}`;
		const kept = sites.get(key);
		if (
			!kept ||
			RANK[finding.verdict] > RANK[kept.verdict] ||
			(RANK[finding.verdict] === RANK[kept.verdict] &&
				CONFIDENCE[finding.confidence] > CONFIDENCE[kept.confidence])
		)
			sites.set(key, finding);
	}
	return [...sites.values()];
}

export async function scanProject(dir: string): Promise<ScanResult> {
	const project = await loadProject(dir);
	if (project.kind === "refused")
		return { kind: "refused", refusal: project.reason, findings: [] };
	if (project.kind === "not-electron") return { kind: "not-electron", findings: [] };
	const ctx = contextOf(project.sources);
	const findings = [...project.skipped];
	for (const source of project.sources) {
		const lines = source.text.split(/\r?\n/);
		for (let i = 0; i < lines.length; i++) {
			findings.push(
				...classifyLine(source.rel, i + 1, lines[i] ?? "", source.role, ctx, source.text),
			);
		}
	}
	return { kind: "electron", main: project.mainRel, findings: onePerSite(findings) };
}
