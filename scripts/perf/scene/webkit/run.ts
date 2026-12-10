/**
 * CLI for the WebKit complex-scene probe. One invocation is one blocking measurement run.
 *
 *   bun scripts/perf/scene/webkit/run.ts --mode cost [--out <json>]
 *   bun scripts/perf/scene/webkit/run.ts --mode latency
 *   bun scripts/perf/scene/webkit/run.ts --mode parity
 *   bun scripts/perf/scene/webkit/run.ts --mode paced --visible   # needs CRUST_SCENE_VISIBLE=1
 *
 * `paced` needs a real frame clock on a window the owner can see, so it refuses unless he has
 * approved that: `--visible` without `CRUST_SCENE_VISIBLE=1` is a refusal that says why. This
 * scaffold never orders a window front, so even an approved paced run is labelled offscreen
 * cadence and is not a substitute for a visible 60 Hz measurement.
 */
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { snapshot } from "../../../../src/cli/perf/conditions.ts";
import { children, frontmost } from "../../frame/proc.ts";
import { bootScene, type SceneBoot } from "./boot.ts";
import { CONFIGS, runCost, screenConfigs } from "./cost.ts";
import { runLatency, runPaced, type LatencyResult } from "./latency.ts";
import { runParity, type ParityResult } from "./parity.ts";
import { finishScene } from "./report.ts";
import type { Row } from "./stats.ts";

const root = resolve(import.meta.dir, "../../../..");
const publicDir = resolve(root, "examples/perf-probe/public/scene");
// Raw readback stays out of the repo: 36.9 MB of RGBA belongs in a temp dir, and the committed
// artefacts are the hash, the stats JSON and a 900x640 PNG beside them.
const frame0Path = resolve(tmpdir(), "crust-scene-frame0.rgba");
const pngPath = resolve(root, "docs/reviews/perf/webkit-scene-frame0.png");
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
	const at = argv.indexOf(`--${name}`);
	return at >= 0 && argv[at + 1] ? (argv[at + 1] as string) : fallback;
};
const MODE = flag("mode", "cost");
const OUT = flag("out", "");
const SAMPLES = Number(flag("samples", "200"));
const FRAMES = Number(flag("frames", "300"));
const VISIBLE = argv.includes("--visible");
// `--size 2560x1664` renders the same scene on another surface; absent, the 3600x2560 reference
// and its longer control ramp are used.
const SIZE = (() => {
	const text = flag("size", "");
	const match = /^(\d+)x(\d+)$/.exec(text);
	return match === null
		? null
		: {
				width: Number(match[1]),
				height: Number(match[2]),
				frames: Number(flag("frames", "300")),
			};
})();
const DEADLINE_MS = Number(flag("deadline", "240000"));

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log("scene: FAIL needs macOS/WebKit");
		return 1;
	}
	if (VISIBLE && process.env.CRUST_SCENE_VISIBLE !== "1") {
		console.log(
			"scene: refusing --visible. A paced run needs a real 60 Hz window on the owner's " +
				"screen, and he has not approved one. Set CRUST_SCENE_VISIBLE=1 only with that " +
				"approval for this run.",
		);
		return 1;
	}
	if (MODE === "paced" && !VISIBLE) {
		console.log(
			"scene: refusing paced without --visible; paced is off by default because an " +
				"offscreen cadence is throttled and is not the 60 Hz question.",
		);
		return 1;
	}
	if (!["cost", "latency", "parity", "paced"].includes(MODE)) {
		console.log(`scene: unknown --mode ${MODE}`);
		return 1;
	}
	const frontBefore = frontmost();
	const childrenBefore = children();
	const startConditions = await snapshot();
	const spec = await Bun.file(resolve(publicDir, "spec.json")).json();
	let boot: SceneBoot | undefined;
	let rows: Row[] = [];
	let failure: string | null = null;
	let latency: LatencyResult | null = null;
	let parity: ParityResult | null = null;
	try {
		boot = await bootScene(
			publicDir,
			frame0Path,
			SIZE === null
				? undefined
				: { width: SIZE.width, height: SIZE.height },
		);
		console.log(
			`scene: webPid=${boot.webPid} gpuPid=${boot.gpuPid ?? "unavailable"} ` +
				`occlusion=${boot.occlusion} keepAwake=${boot.keepAwake} ${boot.info}`,
		);
		if (MODE === "cost") {
			const result = await runCost(
				boot,
				SIZE === null ? CONFIGS : screenConfigs(SIZE.frames),
				DEADLINE_MS,
			);
			rows = result.rows;
			failure = result.failure;
		} else if (MODE === "latency") {
			const result = await runLatency(boot, SAMPLES, DEADLINE_MS);
			latency = result;
			failure = result.failure;
		} else if (MODE === "parity") {
			parity = await runParity(boot, frame0Path, pngPath, DEADLINE_MS);
			failure = parity.failure;
		} else {
			const result = await runPaced(boot, FRAMES, DEADLINE_MS);
			failure = result.failure;
			if (result.row !== null)
				console.log(
					`scene paced offscreen ${JSON.stringify(result.row)} ` +
						"(offscreen cadence, not a visible 60 Hz window)",
				);
		}
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	} finally {
		boot?.cleanup();
	}
	return await finishScene({
		mode: MODE,
		failure,
		boot,
		childrenBefore,
		childrenAfter: children(),
		frontBefore,
		startConditions,
		endConditions: await snapshot(),
		rows,
		latency,
		parity,
		surface: SIZE === null ? null : { width: SIZE.width, height: SIZE.height },
		out: OUT,
		spec,
	});
}

process.exitCode = await main();
