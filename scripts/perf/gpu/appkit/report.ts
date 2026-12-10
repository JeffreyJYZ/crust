/** Every printed table for the AppKit first-frame runner, so the spawn loop stays inside the cap. */
import { MODES, median, pair, type Sample } from "./stamps.ts";

function byMode(samples: Sample[], mode: string): Sample[] {
	return samples.filter((row) => row.mode === mode);
}

export function summarise(samples: Sample[]): void {
	console.log(
		"\nmode         n   exec->main    main->frame   exec->frame   (p50 / p95 ms)",
	);
	for (const mode of MODES) {
		const rows = byMode(samples, mode);
		if (rows.length === 0) continue;
		console.log(
			`${mode.padEnd(12)} ${String(rows.length).padStart(2)}   ` +
				`${pair(rows.map((row) => row.execToMain)).padEnd(13)} ` +
				`${pair(rows.map((row) => row.mainToFrame)).padEnd(13)} ` +
				`${pair(rows.map((row) => row.execToFrame))}`,
		);
	}
	console.log(
		"\ninside main->frame:  app connect    window create   display pass  (p50 / p95 ms)",
	);
	for (const mode of MODES) {
		const rows = byMode(samples, mode);
		if (rows.length === 0) continue;
		console.log(
			`${mode.padEnd(20)} ` +
				`${pair(rows.map((row) => row.connect)).padEnd(15)} ` +
				`${pair(rows.map((row) => row.window)).padEnd(15)} ` +
				`${pair(rows.map((row) => row.draw))}`,
		);
	}
}

/** Latency against host load, because a busy Mac inflates every span it touches. */
export function bins(samples: Sample[]): void {
	const edges: Array<[string, (load: number) => boolean]> = [
		["load <= 2", (l) => l <= 2],
		["2 < load <= 6", (l) => l > 2 && l <= 6],
		["6 < load <= 12", (l) => l > 6 && l <= 12],
		["load > 12", (l) => l > 12],
	];
	console.log("\nexec->frame p50 by load bin (n per mode):");
	for (const [label, test] of edges) {
		const cells = MODES.map((mode) => {
			const rows = samples.filter(
				(row) => row.mode === mode && test(row.load),
			);
			if (rows.length === 0) return `${mode} n/a`;
			return `${mode} ${median(rows.map((row) => row.execToFrame)).toFixed(1)} (${rows.length})`;
		});
		console.log(`  ${label.padEnd(14)} ${cells.join("  ")}`);
	}
}

/** CPU against wall: the instructions do not change with load, so this column survives contention. */
export function cpuAgainstWall(samples: Sample[]): void {
	console.log(
		"\nCPU time against wall time, exec->frame (p50 ms, CPU is load-robust):",
	);
	for (const mode of MODES) {
		const rows = byMode(samples, mode);
		if (rows.length === 0) continue;
		const cpu = median(rows.map((row) => row.cpuMs));
		const wall = median(rows.map((row) => row.execToFrame));
		console.log(
			`  ${mode.padEnd(20)} cpu ${cpu.toFixed(1).padStart(6)}  wall ${wall.toFixed(1).padStart(6)}  waiting ${(wall - cpu).toFixed(1)}`,
		);
	}
}
