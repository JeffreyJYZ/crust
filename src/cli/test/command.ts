/**
 * `crust test`: the supervisor. It captures the frontmost app before anything
 * launches, starts the frontend (only when `dev.url` is set) and one dev-mode
 * runtime child — a driven run needs the dev runtime, because the bridge
 * handshake is published only when `dev.url` is set (`src/runtime.ts`) — waits
 * for that handshake, then runs the user's test file to its own exit code.
 * One-shot, never a watcher: a restart would rotate the bridge token under a
 * connected test. Every exit path funnels into `finish.ts`.
 */

import { join, resolve } from "node:path";
import type { LoadedConfig } from "@/config";
import { exists } from "../util.ts";
import { configOutsideDir } from "./config-path.ts";
import { createEvidenceRun, type EvidenceRun } from "./evidence.ts";
import { finishTestRun } from "./finish.ts";
import { launchTestRun, type LaunchedChildren } from "./launch.ts";
import {
	SIGNAL_NAMES,
	RunFailure,
	defaultDeps,
	effectiveTestPolicies,
	extensionErrorLines,
	type TestCommandOptions,
	type TestSupervisorDeps,
} from "./deps.ts";

export { testRuntimeEnv, effectiveTestPolicies, waitForHandshakePath } from "./deps.ts";
export type { TestCommandOptions } from "./deps.ts";

/** Run one `crust test` invocation to its verdict. See the file header. */
export async function runTestCommand(
	options: TestCommandOptions,
	partial: Partial<TestSupervisorDeps> = {},
): Promise<number> {
	const deps: TestSupervisorDeps = { ...defaultDeps(), ...partial };
	const projectDir = resolve(options.dir);
	const seconds = options.seconds ?? 120;
	const testFileRel = options.testFile ?? options.single ?? "test.ts";
	if (!Number.isFinite(seconds) || seconds < 1) {
		deps.writeErr("crust test: --seconds needs a whole number of at least 1\n");
		return 1;
	}
	const outside = configOutsideDir(projectDir, options.config);
	if (outside !== undefined) {
		deps.writeErr(
			`crust test: --config ${options.config} resolves to ${outside}, outside ${projectDir}; ` +
				"the config must live under --dir\n",
		);
		return 1;
	}
	const startedAt = deps.now();
	let evidence: EvidenceRun | undefined;
	let config: LoadedConfig["config"] | undefined;
	let policies = effectiveTestPolicies(undefined);
	let failure: string | undefined;
	let timedOut = false;
	let interruptedBy: string | undefined;
	let exitCode = 1;
	let thrown: unknown;
	const children: LaunchedChildren = {
		frontend: undefined,
		runtime: undefined,
		testChild: undefined,
		launched: false,
	};
	const pumps: Array<Promise<void>> = [];
	const failRun = (message: string): never => {
		failure = message;
		exitCode = 1;
		deps.writeErr(`crust test: ${message}\n`);
		throw new RunFailure(message);
	};
	const deadline = deps.deadline(seconds * 1000);
	let signalResolve: (signal: string) => void = () => undefined;
	const interrupted = new Promise<string>((done) => {
		signalResolve = done;
	});
	const offs = SIGNAL_NAMES.map((signal) => deps.onSignal(signal, () => signalResolve(signal)));
	const raceRun = async <T>(work: Promise<T>) =>
		await Promise.race([
			work.then((value) => ({ kind: "work", value }) as const),
			deadline.wait.then(() => ({ kind: "timeout" }) as const),
			interrupted.then((signal) => ({ kind: "signal", signal }) as const),
		]);
	const guardRace = <T>(race: Awaited<ReturnType<typeof raceRun<T>>>): T => {
		if (race.kind === "timeout") {
			timedOut = true;
			return failRun(
				`timed out after ${seconds}s (timeout): the run exceeded its --seconds deadline`,
			);
		}
		if (race.kind === "signal") {
			interruptedBy = race.signal;
			return failRun(`interrupted by ${race.signal}`);
		}
		return race.value;
	};
	let captured: Awaited<ReturnType<TestSupervisorDeps["captureFrontmost"]>>;
	try {
		// Every pre-launch await is raced: the signal handlers are installed above, so an un-raced
		// await both swallows Ctrl-C and ignores the --seconds deadline until launch starts.
		captured = guardRace(await raceRun(deps.captureFrontmost().catch(() => undefined)));
		evidence = guardRace(
			await raceRun(createEvidenceRun(projectDir, { now: startedAt, pid: deps.pid() })),
		);
		const loaded = guardRace(
			await raceRun(deps.loadConfig({ dir: projectDir, configPath: options.config })),
		);
		config = loaded.config;
		const devUrl = config.dev?.url;
		const page = join(projectDir, "public", "index.html");
		if (devUrl === undefined && !(await exists(page))) {
			failRun(
				"a driven run needs the dev runtime: dev.url is not set and there is no " +
					"public/index.html, so no page exists to publish a bridge handshake for",
			);
		}
		const backend = guardRace(
			await raceRun(deps.resolveBackendEntry(projectDir, options.entry)),
		);
		if (backend === undefined) {
			failRun(
				options.entry
					? `backend entry ${options.entry} does not exist under ${projectDir}`
					: `no backend entry in ${projectDir}, expected src/main.ts or main.ts`,
			);
		}
		policies = effectiveTestPolicies(config.testing);
		const extensions = guardRace(
			await raceRun(deps.loadExtensions({ projectDir, names: config.extensions })),
		);
		for (const text of extensionErrorLines(extensions.errors))
			deps.writeErr(`  extensions ${text}\n`);
		await launchTestRun({
			deps,
			evidence,
			projectDir,
			devUrl,
			loadedPath: loaded.path,
			entryPath: (backend as { path: string }).path,
			beforeDevCommand: config.dev?.beforeDevCommand,
			ignore: config.dev?.ignore,
			extensionFiles: extensions.loaded,
			testFileRel,
			children,
			pumps,
			raceRun,
			guardRace,
			failRun,
		});
		exitCode = guardRace(await raceRun(children.testChild!.exited));
	} catch (caught) {
		if (caught instanceof RunFailure) {
			exitCode = 1;
		} else {
			thrown = caught;
			exitCode = 1;
			failure = caught instanceof Error ? caught.message : String(caught);
			deps.writeErr(`crust test: ${failure}\n`);
		}
	}
	for (const off of offs) off();
	deadline.cancel();
	const finished = await finishTestRun({
		deps,
		evidence,
		captured,
		launched: children.launched,
		frontend: children.frontend,
		runtime: children.runtime,
		testChild: children.testChild,
		pumps,
		config,
		policies,
		startedAt,
		testFileRel,
		timedOut,
		interruptedBy,
		failure,
		exitCode,
	});
	thrown ??= finished.thrown;
	if (thrown !== undefined) throw thrown;
	return finished.exitCode;
}

/** The `test` handler in the shared command table. */
export async function testCommand(options: TestCommandOptions): Promise<number> {
	return await runTestCommand(options);
}
