/**
 * E2E for `crust test` on the app the docs call the plain scaffold: `templates/default`.
 * That scaffold ships no `dev.url`, and the command refuses a driven run without one (the
 * bridge handshake exists only in dev mode, `src/runtime.ts:121`). So the honest proof is the
 * refusal itself: it must be named, exit 1, open no window, leave no process, keep focus, and
 * still record an evidence directory saying why.
 *
 * Finding F1 (recorded, not fixed here): the docs' "Testing your app" page shows the
 * three-line test against this same scaffold, and `templates/default/crust.config.ts` has no
 * `dev.url`, so the documented first run refuses. The five assertions that need a driven run
 * (exit 0, evidence files, `activation: "never"` + `space: "own"`, manifest exit 0, survivor
 * pids, and the text-never-appears negative) are skipped by design; this file asserts the
 * refusal's cleanliness instead. It never edits `templates/`.
 */

import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { applyTokens, nameTokens } from "../src/cli/scaffold.ts";
import {
	captureFrontmost,
	clearSurvivors,
	guardFocus,
	restoreFocus,
	Verdict,
} from "./e2e-harness.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const CLI = join(REPO_ROOT, "src/cli/index.ts");
const REFUSAL = "a driven run needs the dev runtime: dev.url is not set";
const TEST_LINES = [
	'await capture.waitForText("#answer", "hello crust");',
	'await drive.click("#answer");',
	'await capture("main");',
	"",
].join("\n");

/** One command run, with the frontmost samples taken while it was alive. */
interface Run {
	code: number | null;
	err: string;
	during: string[];
	pid: number;
	evidence?: string;
	manifest?: Record<string, unknown>;
}

function killGroup(pid: number): void {
	for (const target of [-pid, pid]) {
		try {
			process.kill(target, "SIGKILL");
			return;
		} catch {}
	}
}

/** Whether a pid is still in the process table. */
function alive(pid: number): boolean {
	const ps = Bun.spawnSync(["ps", "-p", String(pid)], { stdout: "ignore", stderr: "ignore" });
	return ps.exitCode === 0;
}

/** Spawn `crust test`, sample the frontmost app while it runs, and read the verdict. */
async function runCli(dir: string, seconds: number, budgetMs: number): Promise<Run> {
	const child = Bun.spawn({
		cmd: ["bun", "run", CLI, "test", "test.ts", "--dir", dir, "--seconds", String(seconds)],
		cwd: REPO_ROOT,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		detached: true,
	});
	const pumped = Promise.all([
		new Response(child.stderr).text(),
		new Response(child.stdout).text(),
	]);
	let exited = false;
	const settled = child.exited.then((code) => {
		exited = true;
		return code;
	});
	const during: string[] = [];
	const sampling = (async () => {
		while (!exited) {
			const front = await captureFrontmost().catch(() => undefined);
			if (front !== undefined) during.push(front.name);
			await Bun.sleep(300);
		}
	})();
	const outcome = await Promise.race([settled, Bun.sleep(budgetMs).then(() => "deadline")]);
	if (outcome === "deadline") {
		killGroup(child.pid);
		await settled;
	}
	const [err] = await pumped.catch(() => [""]);
	await sampling;
	const base = join(dir, ".crust", "test");
	const last = (await readdir(base).catch(() => [] as string[])).sort().at(-1);
	const evidence = last === undefined ? undefined : join(base, last);
	const parsed = evidence
		? await readFile(join(evidence, "manifest.json"), "utf8").catch(() => "null")
		: "null";
	return {
		code: outcome === "deadline" ? null : (outcome as number),
		err,
		during,
		pid: child.pid,
		evidence,
		manifest: JSON.parse(parsed) ?? undefined,
	};
}

/** Copy the vanilla scaffold, substitute its tokens, and install its dependencies. */
async function provision(dir: string): Promise<string | undefined> {
	await cp(join(REPO_ROOT, "templates", "default"), dir, { recursive: true });
	const tokens = nameTokens("crust-e2e-test");
	for (const file of ["package.json", "crust.config.ts", join("public", "index.html")])
		await writeFile(join(dir, file), applyTokens(await readFile(join(dir, file)), tokens));
	const install = Bun.spawnSync(["bun", "install"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
	if (install.exitCode !== 0) return `bun install: ${install.stderr.toString().trim()}`;
	return undefined;
}

/** The refusal proof: named, exit 1, no window, no survivor, focus kept, evidence recorded. */
async function proof(verdict: Verdict, before: string | undefined): Promise<number> {
	const check = verdict.check.bind(verdict);
	const dir = await mkdtemp(join(tmpdir(), `crust-e2e-test-${Date.now().toString(36)}-`));
	const spawned: number[] = [];
	try {
		const problem = await provision(dir);
		if (problem !== undefined) {
			check("scaffold", false, problem);
			return verdict.report("e2e:test");
		}
		await writeFile(join(dir, "test.ts"), TEST_LINES);
		const run = await runCli(dir, 30, 90_000);
		spawned.push(run.pid);
		const code = run.code === null ? "the deadline killed it" : `exit ${run.code}`;
		check("refusal exit", run.code === 1, code);
		check("refusal named", run.err.includes(REFUSAL), REFUSAL);
		const manifest = run.manifest;
		check(
			"evidence recorded",
			run.evidence !== undefined && existsSync(join(run.evidence, "manifest.json")),
			run.evidence ?? "no .crust/test run directory",
		);
		check(
			"manifest says why",
			manifest?.exitCode === 1 && String(manifest?.error ?? "").includes(REFUSAL),
			`exitCode ${String(manifest?.exitCode)}: ${String(manifest?.error ?? "no error")}`,
		);
		const pids = Object.values((manifest?.pids ?? {}) as Record<string, number>);
		const roles = Object.keys((manifest?.pids ?? {}) as Record<string, number>).join(",");
		check("no window", roles === "supervisor", `pids ${roles || "none"}`);
		const live = pids.filter((pid) => alive(pid));
		check("no survivors", live.length === 0, live.join(",") || "all gone");
		const after = (await captureFrontmost().catch(() => undefined))?.name;
		const seen = run.during.concat(after ?? "no after sample");
		const wrong = seen.filter((name) => name !== before);
		const trail = `before ${String(before)} during ${run.during.join(" > ") || "none"}`;
		check(
			"focus untouched",
			before !== undefined && after === before && wrong.length === 0,
			`${trail} after ${String(after)}`,
		);
		console.log(`note  F1  ${REFUSAL}  (${code})`);
		return verdict.report("e2e:test");
	} finally {
		for (const pid of spawned) killGroup(pid);
		await clearSurvivors(dir).catch(() => undefined);
		const gone = await rm(dir, { recursive: true, force: true }).catch(() => "failed");
		if (gone === "failed") console.log(`note  scratch dir not removed: ${dir}`);
	}
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(`e2e:test: SKIP  this proof opens a macOS window; on ${process.platform}`);
		return 1;
	}
	// Captured before any spawn, and restored from the `finally` whatever the run does.
	const frontmost = guardFocus();
	try {
		return await proof(new Verdict(), frontmost?.name);
	} finally {
		await restoreFocus(frontmost);
	}
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e:test: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
