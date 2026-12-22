#!/usr/bin/env bun
/**
 * `crust dev` from a compiled binary, the path no other proof covers. Two things only fail inside an executable: the runtime child needs an interpreter and a crust-only machine has no `bun` on PATH, so the binary re-executes itself as `crust runtime <file>`; and the generated runner names the framework by absolute path while `/$bunfs` is mounted in one process only, so a child gets the materialised copy.
 * Both shapes are exercised (single file and `crust dev --dir`), the interpreter case twice, Bun on PATH and a deliberately bare one are different branches. Survivors are checked after both runs, not only the last. Fixture in `dev-binary/fixture.ts`.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { clearSurvivors, guardFocus, restoreFocus, survivorsOf, Verdict } from "./e2e-harness.ts";
import { checkFrameworkTree } from "./dev-binary/framework.ts";
import { lastLine } from "./lib/text.ts";
import { runOnce } from "./dev-binary/run.ts";
import {
	BIN,
	bare,
	ECHO,
	GREET,
	INFO,
	NO_BUN_PATH,
	SINGLE_PAGE,
	WINDOW,
} from "./dev-binary/fixture.ts";

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(
			`e2e-dev-binary: SKIP  this proof opens a macOS window; running ${process.platform}/${process.arch}`,
		);
		return 1;
	}

	const verdict = new Verdict();
	// Armed before any `dev` run opens a window. Its decision is what the `finally` restores;
	// a Ctrl-C runs no `finally`, so the guard also restores on `exit` and the three signals.
	const frontmost = guardFocus();
	// Everything below can throw, a missing binary, a full temp directory, a `pgrep` that
	// will not answer, so it all sits inside the `try` and the restore is reachable from
	// each of those paths rather than only from the happy one.
	let workspace: string | undefined;
	/** Every path this script's own processes name on their argv; filled once known. */
	const patterns: string[] = [];
	try {
		const hasBinary = await Bun.file(BIN).exists();
		verdict.check(
			"binary",
			hasBinary,
			hasBinary ? `${BIN}` : `${BIN} is missing, run "bun run build:standalone" first`,
		);
		if (!hasBinary) return verdict.report("e2e-dev-binary");

		const version = Bun.spawnSync([...bare(NO_BUN_PATH), "--version"])
			.stdout.toString()
			.trim();
		// `bare()` starts the binary with env -i: HOME and TMPDIR travel, XDG_CACHE_HOME does
		// not. So the tree it resolves is the default private cache under HOME, regardless of
		// whatever XDG override this harness itself runs with.
		const tree = join(homedir(), ".cache", "crust", "framework", version);

		// The fallback interpreter exists at all: the binary, told to be Bun, answers as one.
		const probe = join(tmpdir(), "crust-e2e-dev-bin-probe.ts");
		await writeFile(probe, "process.stdout.write(Bun.version);", "utf8");
		const beBun = Bun.spawnSync([...bare(NO_BUN_PATH), "runtime", probe], {
			timeout: 20_000,
		});
		verdict.check(
			"interpreter",
			beBun.exitCode === 0 && beBun.stdout.toString().trim().length > 0,
			beBun.exitCode === 0
				? `${basename(BIN)} runtime answers as Bun ${beBun.stdout.toString().trim()}`
				: `${basename(BIN)} runtime exited ${beBun.exitCode}: ${lastLine(beBun.stderr.toString()) || "no output"}`,
		);

		// `Bun.which` is what the CLI consults, so the empty answer is the premise of the
		// no-Bun run rather than an assumption about what PATH contains.
		const which = Bun.spawnSync([
			"/usr/bin/env",
			"-i",
			`PATH=${NO_BUN_PATH}`,
			"/usr/bin/which",
			"bun",
		]);
		verdict.check(
			"no bun on PATH",
			which.exitCode !== 0,
			which.exitCode !== 0
				? `${NO_BUN_PATH} has no bun, so dev must use the binary itself`
				: `bun is on ${NO_BUN_PATH}, so the fallback is not under test`,
		);

		workspace = await mkdtemp(join(tmpdir(), "crust-e2e-dev-bin-"));
		const single = join(workspace, "single");
		const project = join(workspace, "project");
		const page = join(single, "app.js");
		await mkdir(single, { recursive: true });
		await writeFile(page, SINGLE_PAGE, "utf8");

		// Every process this script starts names one of these two paths on its own argv,
		// which is what makes "nothing survives" a real assertion.
		patterns.push(page, project);
		/** The runner directory a single-file `dev` writes into; checked, never cleared. */
		const RUNNER = join(tmpdir(), "crust-single-");
		for (const pattern of patterns) await clearSurvivors(pattern).catch(() => undefined);

		await runOnce(verdict, "single, bun", [BIN, "dev", page], single, [INFO, ECHO]);
		await runOnce(verdict, "single, no bun", [...bare(NO_BUN_PATH), "dev", page], single, [
			INFO,
			ECHO,
		]);

		// The runner the single-file path generated imports the framework by absolute path.
		// The location alone proves little, so check the cache's privacy, marker and refusal too.
		const isPrivateTree = await checkFrameworkTree(verdict, tree, page, single);

		// 2. The project shape: `crust init`, then `crust dev --dir`. The scaffold's own
		// `crust` dependency is linked to the tree the binary extracted rather than
		// installed, because installing needs a package manager and this proof is about
		// running with none. The same realpath means the app module is one instance.
		const init = Bun.spawnSync([...bare(NO_BUN_PATH), "init", project], { cwd: workspace });
		const scaffolded = await Bun.file(join(project, "main.ts")).exists();
		verdict.check(
			"init",
			init.exitCode === 0 && scaffolded,
			init.exitCode === 0 && scaffolded
				? `${basename(project)} scaffolded by the binary`
				: `exited ${init.exitCode}: ${lastLine(init.stderr.toString())}`,
		);

		if (scaffolded && isPrivateTree) {
			await mkdir(join(project, "node_modules"), { recursive: true });
			await symlink(tree, join(project, "node_modules", "crust"), "dir");
			await runOnce(
				verdict,
				"project, no bun",
				[...bare(NO_BUN_PATH), "dev", "--dir", project],
				project,
				[WINDOW, GREET],
			);
		}

		// 3. Nothing survives: each probe signalled the process group rather than the parent
		// alone, so the CLI, its runtime child and WebKit's helpers all had to leave. The
		// runner directory is checked but never cleared, another lane could own one.
		const survivors: number[] = [];
		for (const pattern of [...patterns, RUNNER])
			survivors.push(...(await survivorsOf(pattern)));
		verdict.check(
			"no survivors",
			survivors.length === 0,
			survivors.length === 0
				? "no dev, runtime or page process remains"
				: `pid ${survivors.join(", ")} still running`,
		);
	} finally {
		for (const pattern of patterns) await clearSurvivors(pattern).catch(() => undefined);
		if (workspace !== undefined)
			await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
		// Last, so a red run does not leave the human looking at the window it opened.
		await restoreFocus(frontmost, { activated: true });
	}

	return verdict.report("e2e-dev-binary");
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-dev-binary: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	if (process.env.CRUST_E2E_TRACE === "1" && error instanceof Error) console.log(error.stack);
	process.exit(1);
}
