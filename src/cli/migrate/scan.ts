/**
 * `crust migrate --check` classification core: read an Electron project, never write to it or run
 * it, and return one finding per call site with a confidence the caller can print.
 */

import { type ScanResult, contextOf, loadProject } from "./project.ts";
import { classifyLine } from "./rules.ts";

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
			findings.push(...classifyLine(source.rel, i + 1, lines[i] ?? "", source.role, ctx));
		}
	}
	return { kind: "electron", main: project.mainRel, findings };
}
