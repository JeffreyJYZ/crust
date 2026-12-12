/**
 * E2E for `crust test` on the plain `templates/default` scaffold: no `dev.url`, no Vite, no
 * frontend command. It proves the documented run: exit 0, the full evidence file set,
 * `activation: "never"` + `space: "own"` on a real runtime, a clean manifest, the runtime pid
 * gone, and focus untouched before, during and after. The second app proves the failure
 * direction: a `waitForText` that can never pass exits 1 naming `never showed` and the selector,
 * prints its evidence directory, and records the non-zero exit.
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
const TEST_LINES = [
	'await capture.waitForText("#answer", "hello crust");',
	'await drive.click("#answer");',
	'await capture("main");',
	"",
].join("\n");
const NEVER_PASSES = 'await capture.waitForText("#answer", "hello crust but this never appears");';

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
	if (outcome === "deadline") killGroup(child.pid);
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

/** The driven pass, then the negative direction, then cleanup. */
async function proof(verdict: Verdict, before: string | undefined): Promise<number> {
	const check = verdict.check.bind(verdict);
	const stamp = Date.now().toString(36);
	const pos = await mkdtemp(join(tmpdir(), `crust-e2e-test-pos-${stamp}-`));
	const fail = await mkdtemp(join(tmpdir(), `crust-e2e-test-fail-${stamp}-`));
	const spawned: number[] = [];
	try {
		for (const dir of [pos, fail]) {
			const problem = await provision(dir);
			if (problem !== undefined) check("scaffold", false, problem);
			if (problem !== undefined) return verdict.report("e2e:test");
		}
		await writeFile(join(pos, "test.ts"), TEST_LINES);
		await writeFile(join(fail, "test.ts"), `${NEVER_PASSES}\n`);

		const run = await runCli(pos, 120, 210_000);
		spawned.push(run.pid);
		const why = run.code === null ? "the deadline killed it" : `exit ${run.code}`;
		check("pass exit", run.code === 0, why);
		const want = ["manifest.json", "app.jsonl", "runtime.stderr.log"];
		want.push("test.stdout.log", "test.stderr.log", "runner.ts");
		const here = run.evidence ?? "";
		const missing = want.filter((f) => !here || !existsSync(join(here, f)));
		const gap = missing.join(", ") || run.evidence || "none";
		check("evidence files", here !== "" && missing.length === 0, gap);
		const m = run.manifest;
		const pids = (m?.pids ?? {}) as Record<string, number>;
		const policies = `activation ${String(m?.activation)} space ${String(m?.space)}`;
		const real = m?.activation === "never" && m?.space === "own" && pids.runtime !== undefined;
		check("manifest policies", real, policies);
		const ended = `exitCode ${String(m?.exitCode)} error ${String(m?.error ?? "none")}`;
		check("manifest exit", m?.exitCode === 0, ended);
		const runtime = pids.runtime;
		const state = runtime === undefined ? "no runtime pid" : `pid ${runtime} gone`;
		check("runtime gone", runtime !== undefined && !alive(runtime), state);
		const after = (await captureFrontmost().catch(() => undefined))?.name;
		const trail = `before ${String(before)} during ${run.during.join(" > ") || "none"}`;
		const moved = [after, ...run.during].filter((name) => name !== before);
		const focused = before !== undefined && after === before && moved.length === 0;
		const focus = `${trail} after ${String(after)}`;
		check("focus untouched", focused && run.during.length > 0, focus);

		const bad = await runCli(fail, 30, 120_000);
		spawned.push(bad.pid);
		const badWhy = bad.code === null ? "the deadline killed it" : `exit ${bad.code}`;
		check("fail exit", bad.code === 1, badWhy);
		const names = bad.err.includes("never showed") && bad.err.includes("#answer");
		check("fail named", names, "never showed #answer");
		const printed = (bad.err.match(/evidence {2}\S*\.crust\/test\/\S+/) ?? ["not printed"])[0];
		check("fail evidence", printed !== "not printed", printed);
		const f = bad.manifest;
		const stopped = typeof f?.exitCode === "number" && f.exitCode !== 0;
		check("fail manifest", stopped, `exitCode ${String(f?.exitCode)}`);
		return verdict.report("e2e:test");
	} finally {
		for (const pid of spawned) killGroup(pid);
		for (const dir of [pos, fail]) {
			await clearSurvivors(dir).catch(() => undefined);
			const gone = await rm(dir, { recursive: true, force: true }).catch(() => "failed");
			if (gone === "failed") console.log(`note  scratch dir not removed: ${dir}`);
		}
	}
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(`e2e:test: SKIP  this proof opens a macOS window; on ${process.platform}`);
		return 1;
	}
	// Captured before any spawn, restored from the `finally` whatever the run does.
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
