import type { DropFile } from "../drop/types";
import { materialise } from "../drop/materialise";
import { retryCleanup } from "./cleanup";
import type { PipelinePorts, ShellResult, StepReport } from "./types";

export interface ElectronReport {
	counts: Record<string, number>;
	findings: { file: string; line: number; reason: string }[];
}

export interface ElectronRunOptions {
	work: string;
	files: DropFile[];
	ports: PipelinePorts;
	onStep?: (r: StepReport) => void;
}

export async function runElectron(opts: ElectronRunOptions): Promise<ElectronReport> {
	const { work, ports } = opts;
	await retryCleanup(work, ports.fs);
	const appDir = `${work}/app`;
	await materialise(opts.files, appDir, ports.fs);
	const migrate: ShellResult = await ports.shell.run(
		"crust",
		["migrate", "--check", appDir, "--json"],
		work,
		() => {},
	);
	opts.onStep?.({ step: "migrate", detail: migrate.stderr || migrate.stdout || "" });
	if (migrate.exitCode !== 0) {
		throw new Error(migrate.stderr || "migrate failed");
	}
	let raw: { counts?: Record<string, number>; findings?: { file: string; line: number; reason: string; verdict?: string }[] } = {};
	try {
		raw = JSON.parse(migrate.stdout);
	} catch {
		raw = {};
	}
	const findings = raw.findings ?? [];
	const counts: Record<string, number> = raw.counts ?? {};
	if (!raw.counts) {
		for (const f of findings) {
			const v = f.verdict ?? "unknown";
			counts[v] = (counts[v] ?? 0) + 1;
		}
	}
	return { counts, findings };
}