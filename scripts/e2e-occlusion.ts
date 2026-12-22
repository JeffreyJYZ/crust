/**
 * Four arms in one run, each launching the same bundle with `testing.activation: "none"`:
 * A no hold stalls, B `testing.hold` progresses, C explicit release restores, D TTL expiry
 * restores. C and D are separate launches: each has one five-second capture and its own derived
 * budget, so a failure names which restore path broke. A timeout is INCONCLUSIVE, never red or
 * green. Nothing fronts, nothing moves the cursor, and every process and the scratch tree are gone.
 */
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardFocus, restoreFocus, survivorsOf, Verdict } from "./e2e-harness.ts";
import { byTag } from "./occlusion/answers.ts";
import { checkArmA, checkArmB } from "./occlusion/checks.ts";
import { checkArmC, checkArmD } from "./occlusion/checks/restore.ts";
import {
	C_BUDGET_MS,
	D_BUDGET_MS,
	EXIT_FAIL,
	EXIT_INCONCLUSIVE,
	LAUNCH_TIMEOUT_MS,
} from "./occlusion/constants.ts";
import { READ_ONLY_DETAIL, pointerWriteUses } from "./occlusion/pointer-safety.ts";
import { build, launch, type Launch } from "./occlusion/proof.ts";
import { REPO_ROOT, sandbox } from "./occlusion/sandbox.ts";

type Arm = "A" | "B" | "C" | "D";
const BUDGET: Record<Arm, number> = {
	A: LAUNCH_TIMEOUT_MS,
	B: LAUNCH_TIMEOUT_MS,
	C: C_BUDGET_MS,
	D: D_BUDGET_MS,
};

function sample(arm: Launch | undefined, tag: string): { frames: number; beats: number } {
	if (arm === undefined) return { frames: 0, beats: 0 };
	const answer = byTag(arm.answers).get(tag) as { frames?: number; beats?: number } | undefined;
	return { frames: Number(answer?.frames ?? 0), beats: Number(answer?.beats ?? 0) };
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(
			`e2e-occlusion: SKIP  needs an Aqua session; running ${process.platform}/${process.arch}`,
		);
		return EXIT_FAIL;
	}
	const verdict = new Verdict();
	const frontmost = guardFocus();
	const scratch = await mkdtemp(join(tmpdir(), "crust-e2e-occlusion-"));
	const held: Partial<Record<Arm, Launch>> = {};
	let binary: string | undefined;
	try {
		await sandbox(scratch);
		binary = await build(verdict, scratch);
		if (binary === undefined) return verdict.report("e2e-occlusion");
		const writes = await pointerWriteUses(REPO_ROOT);
		verdict.check(
			"pointer left alone",
			writes.length === 0,
			writes.length === 0 ? READ_ONLY_DETAIL : writes.join("; "),
		);
		for (const arm of ["A", "B", "C", "D"] as const) {
			const run = await launch(binary, arm, BUDGET[arm]);
			if (run.run.timedOut) {
				console.log(
					`e2e-occlusion: INCONCLUSIVE arm ${arm} did not finish inside ` +
						`${BUDGET[arm]} ms; a timeout is not a red verdict`,
				);
				return EXIT_INCONCLUSIVE;
			}
			held[arm] = run;
			const left = await survivorsOf(binary);
			verdict.check(`${arm} no survivors`, left.length === 0, `pids=[${left.join(",")}]`);
			const counts = sample(
				run,
				arm === "A" || arm === "B" ? `${arm}.sample` : `${arm}.during`,
			);
			verdict.check(
				`${arm} within budget`,
				run.wallMs <= BUDGET[arm],
				`${run.wallMs}ms of ${BUDGET[arm]}ms; frames=${counts.frames} beats=${counts.beats}`,
			);
			if (arm === "A") checkArmA(verdict, run);
			else if (arm === "B") checkArmB(verdict, run);
			else if (arm === "C") checkArmC(verdict, run);
			else checkArmD(verdict, run);
		}
		const b = sample(held.B, "B.sample").frames;
		const c = sample(held.C, "C.during").frames;
		const d = sample(held.D, "D.during").frames;
		verdict.check(
			"drawn frames",
			Math.max(b, c, d) > 0,
			`B=${b} C=${c} D=${d}; a run with zero drawn frames fails`,
		);
	} finally {
		if (binary !== undefined) {
			const pids = await survivorsOf(binary).catch(() => [] as number[]);
			for (const pid of pids) {
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					/* already gone */
				}
			}
		}
		await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
		await restoreFocus(frontmost, { activated: false });
	}
	const gone = await stat(scratch)
		.then(() => false)
		.catch(() => true);
	verdict.check("scratch gone", gone, gone ? `removed ${scratch}` : `${scratch} still exists`);
	return verdict.report("e2e-occlusion");
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-occlusion: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(EXIT_FAIL);
}
