/**
 * The `crust migrate --check` report. A `command` target is the only kind that gets a platform
 * column, and a target that is `none` on this platform says so instead of reading as available.
 */

import type { Finding, ScanResult } from "./project.ts";
import { supports } from "./support.ts";

const PLATFORMS: NodeJS.Platform[] = ["darwin", "win32", "linux"];
const SHORT: Record<string, string> = { darwin: "darwin", win32: "win", linux: "linux" };

export type Support = "real" | "partial" | "none" | "unknown";

export interface Resolved {
	kind: "command" | "backend" | "none";
	current: Support | "main.ts" | "n/a";
	platforms?: Record<string, Support>;
}

function pair(target: string): [string, string] | undefined {
	const [namespace, command] = target.split(".");
	return namespace && command ? [namespace, command] : undefined;
}

export function resolveFinding(finding: Finding, platform: NodeJS.Platform): Resolved {
	if (finding.verdict !== "map" || finding.crust === undefined) {
		return { kind: "none", current: "n/a" };
	}
	if (finding.target === "backend") return { kind: "backend", current: "main.ts" };
	if (finding.target !== "command") return { kind: "none", current: "n/a" };
	const names = pair(finding.crust);
	if (!names) return { kind: "command", current: "unknown" };
	const platforms = Object.fromEntries(
		PLATFORMS.map((name) => [name, supports(names[0], names[1], name)]),
	) as Record<string, Support>;
	return { kind: "command", current: supports(names[0], names[1], platform), platforms };
}

function platformColumn(resolved: Resolved, platform: NodeJS.Platform): string {
	const platforms = resolved.platforms ?? {};
	const names = (support: Support): string =>
		PLATFORMS.filter((name) => platforms[name] === support)
			.map((name) => SHORT[name] ?? name)
			.join("/");
	const real = names("real");
	const partial = names("partial");
	const base =
		real.length === 0 ? "no platform" : real === "darwin/win/linux" ? real : `${real} only`;
	const extra = partial.length > 0 ? `${base}, partial on ${partial}` : base;
	const here = SHORT[platform] ?? platform;
	return platforms[platform] === "real" || platforms[platform] === "partial"
		? extra
		: `${extra}, not on ${here}`;
}

export function detail(finding: Finding, resolved: Resolved, platform: NodeJS.Platform): string {
	if (resolved.kind === "backend") return `${finding.crust}, main.ts`;
	if (resolved.kind === "command")
		return `${finding.crust}, ${platformColumn(resolved, platform)}`;
	if (finding.verdict === "map" && finding.crust) return finding.crust;
	return finding.reason;
}

export function counts(result: ScanResult): { map: number; shim: number; rewrite: number } {
	const count = (verdict: string): number =>
		result.findings.filter((finding) => finding.verdict === verdict).length;
	return { map: count("map"), shim: count("shim"), rewrite: count("rewrite") };
}

export function textReport(dir: string, result: ScanResult, platform: NodeJS.Platform): string[] {
	const lines = [
		`crust migrate --check ${dir}`,
		`electron        yes    main = ${result.main ?? "?"}`,
	];
	const { map, shim, rewrite } = counts(result);
	lines.push(`findings        map ${map}   shim ${shim}   rewrite ${rewrite}`);
	const missing = result.findings.filter((finding) => {
		const resolved = resolveFinding(finding, platform);
		return resolved.kind === "command" && resolved.current !== "real";
	}).length;
	lines.push(
		`platform        ${platform}, ${missing} finding${missing === 1 ? "" : "s"} ` +
			"map to a command this platform lacks",
		"",
	);
	for (const finding of result.findings) {
		const resolved = resolveFinding(finding, platform);
		lines.push(
			`${finding.file}:${finding.line}   ${finding.verdict.padEnd(7)} ` +
				`${finding.electron.padEnd(24)} ${detail(finding, resolved, platform)}`,
		);
	}
	return lines;
}

export function jsonReport(result: ScanResult, platform: NodeJS.Platform): string {
	const findings = result.findings.map((finding) => ({
		file: finding.file,
		line: finding.line,
		snippet: finding.snippet,
		electron: finding.electron,
		verdict: finding.verdict,
		reason: finding.reason,
		crust: finding.crust ?? null,
		target: finding.target ?? null,
		confidence: finding.confidence,
		support: resolveFinding(finding, platform),
	}));
	const root: Record<string, unknown> = { kind: result.kind };
	if (result.refusal !== undefined) root.refusal = result.refusal;
	if (result.main !== undefined) root.main = result.main;
	root.platform = platform;
	root.findings = findings;
	return JSON.stringify(root, null, 2);
}
