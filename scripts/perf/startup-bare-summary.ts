/** The bare probe's summary command: nearest-rank p50/p95 over the samples of one arm. */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export async function summary(samples: string, arm: string): Promise<number> {
	const names = (await readdir(samples).catch(() => []))
		.filter((name) => name.startsWith(`${arm}-`) && name.endsWith(".json"))
		.sort();
	const records = await Promise.all(
		names.map(async (name) => JSON.parse(await readFile(join(samples, name), "utf8"))),
	);
	const totals = records.map((record) => record.totalMs as number).sort((a, b) => a - b);
	if (totals.length === 0) {
		console.log("startup-bare: no samples");
		return 1;
	}
	const p = (q: number): number =>
		totals[Math.min(totals.length - 1, Math.ceil(q * totals.length) - 1)] ?? 0;
	console.log(
		`${arm}: n=${totals.length} p50=${p(0.5)} p95=${p(0.95)} max=${totals.at(-1)} min=${totals[0]}`,
	);
	return 0;
}
