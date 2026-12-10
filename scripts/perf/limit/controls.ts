/**
 * Control matrix for the limit probe: prove the harness times the axis it names before any crossing
 * is read. `fill` K=1 must land on the clear-only `null` floor and cost must rise with K, `geometry`
 * with N and `calls` with D. One boot, one pass, each config run through the same synchronous
 * forced-completion path the report uses. Usage: bun scripts/perf/limit/controls.ts [--ms 600]
 */
import { resolve } from "node:path";
import { snapshot } from "../../../src/cli/perf/conditions.ts";
import { bootLimit } from "./boot.ts";

const publicDir = resolve(
	import.meta.dir,
	"../../../examples/perf-probe/public/limit",
);
const argv = process.argv.slice(2);
const at = argv.indexOf("--ms");
const MS = at >= 0 && argv[at + 1] ? Number(argv[at + 1]) : 600;

interface Case {
	id: string;
	axis: string;
	value: number;
}

const cases: Case[] = [
	{ id: "null", axis: "null", value: 0 },
	{ id: "fill-1", axis: "fill", value: 1 },
	{ id: "fill-2", axis: "fill", value: 2 },
	{ id: "fill-4", axis: "fill", value: 4 },
	{ id: "fill-8", axis: "fill", value: 8 },
	{ id: "fill-16", axis: "fill", value: 16 },
	{ id: "fill-64", axis: "fill", value: 64 },
	{ id: "fill-256", axis: "fill", value: 256 },
	{ id: "geometry-1000", axis: "geometry", value: 1000 },
	{ id: "geometry-10000", axis: "geometry", value: 10000 },
	{ id: "geometry-100000", axis: "geometry", value: 100000 },
	{ id: "geometry-400000", axis: "geometry", value: 400000 },
	{ id: "calls-1", axis: "calls", value: 1 },
	{ id: "calls-1000", axis: "calls", value: 1000 },
	{ id: "calls-10000", axis: "calls", value: 10000 },
	{ id: "calls-40000", axis: "calls", value: 40000 },
	{ id: "canvas-1000", axis: "canvas2d", value: 1000 },
	{ id: "canvas-10000", axis: "canvas2d", value: 10000 },
	{ id: "canvas-100000", axis: "canvas2d", value: 100000 },
];

const boot = await bootLimit(publicDir);
try {
	const before = await snapshot();
	console.log(
		`controls: ${boot.info} load ${before.load.one.toFixed(2)} (${before.load.one > 2 ? "CONTAMINATED" : "clean"})`,
	);
	for (const item of cases) {
		const reply = JSON.parse(
			await boot.evaluate(
				`window.__limit.run(${JSON.stringify({ ...item, durationMs: MS })})`,
			),
		) as {
			ok: boolean;
			reason?: string;
			row?: Record<string, number | null>;
		};
		if (reply.ok !== true || reply.row === undefined) {
			console.log(
				`controls ${item.id} unavailable: ${reply.reason ?? "no row"}`,
			);
			continue;
		}
		const row = reply.row;
		console.log(
			`controls ${item.id.padEnd(16)} frames ${String(row.frames).padStart(4)} ` +
				`p50 ${String(row.costP50).padStart(5)} p95 ${String(row.costP95).padStart(5)} ` +
				`enc ${String(row.encP50).padStart(5)} read ${String(row.readP50).padStart(5)} ms`,
		);
	}
	const after = await snapshot();
	console.log(`controls: load after ${after.load.one.toFixed(2)}`);
} finally {
	boot.cleanup();
	process.exit(0);
}
