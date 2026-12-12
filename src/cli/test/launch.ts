/**
 * The launch half of a `crust test` run: frontend (only when configured),
 * the dev-server wait, the dev-mode runtime, the handshake wait, the runner
 * entry, and the test child. Every child is registered with the caller the
 * moment it spawns, so a failure halfway through launch still tears down
 * everything that did start. The runtime is `spawnRuntime` with the test env
 * overlay; the handshake it publishes is the gate for starting the test
 * child, bounded by the whole-run deadline through the caller's race.
 */

import { resolve } from "node:path";
import { DEV_HANDSHAKE_FILE_VAR, devHandshakePath } from "@/dev-handshake-path.ts";
import { tokenForLabel } from "@/test/connect.ts";
import { bridgeEnv } from "../dev/frontend.ts";
import { devTimeoutMessage } from "../dev/timeout.ts";
import { exists } from "../util.ts";
import type { EvidenceRun } from "./evidence.ts";
import { teeStream, type ChildHandle } from "./spawn.ts";
import {
	testRuntimeEnv,
	type FailRun,
	type GuardRace,
	type RaceRun,
	type TestSupervisorDeps,
} from "./deps.ts";

/** The children a launch has started, registered as they spawn. */
export interface LaunchedChildren {
	frontend: ChildHandle | undefined;
	runtime: ChildHandle | undefined;
	testChild: ChildHandle | undefined;
	launched: boolean;
}

/** Everything launch needs from the supervisor. */
export interface LaunchArgs {
	deps: TestSupervisorDeps;
	evidence: EvidenceRun;
	projectDir: string;
	/** The bundle server's URL; undefined for a plain app the bridge serves itself. */
	devUrl: string | undefined;
	loadedPath: string;
	entryPath: string;
	beforeDevCommand: string | undefined;
	ignore: readonly string[] | undefined;
	extensionFiles: readonly string[];
	testFileRel: string;
	children: LaunchedChildren;
	pumps: Array<Promise<void>>;
	raceRun: RaceRun;
	guardRace: GuardRace;
	failRun: FailRun;
}

/** Start the frontend, the runtime, and finally the test child. Returns once the test child is spawned. */
export async function launchTestRun(args: LaunchArgs): Promise<void> {
	const { deps, evidence } = args;
	const tee = (
		child: ChildHandle,
		stderrStream: "frontendStderr" | "runtimeStderr" | "testStderr" | undefined,
		stdoutStream: "testStdout" | undefined,
	): void => {
		args.pumps.push(
			teeStream(child.stderr, deps.writeErr, (text) =>
				stderrStream === undefined
					? Promise.resolve()
					: evidence.append(stderrStream, text),
			),
		);
		args.pumps.push(
			teeStream(child.stdout, deps.writeOut, (text) =>
				stdoutStream === undefined
					? Promise.resolve()
					: evidence.append(stdoutStream, text),
			),
		);
	};
	if (args.beforeDevCommand !== undefined) {
		const needsInstall = await deps.missingInstall(args.projectDir);
		if (needsInstall !== undefined) args.failRun(needsInstall);
		deps.writeOut(`  frontend  ${args.beforeDevCommand}\n`);
		args.children.frontend = deps.spawnFrontend({
			beforeDevCommand: args.beforeDevCommand,
			cwd: args.projectDir,
			env: { ...process.env, ...bridgeEnv(args.devUrl, args.projectDir) },
		});
		args.children.launched = true;
		tee(args.children.frontend, "frontendStderr", undefined);
	}
	const ready =
		args.devUrl === undefined
			? true
			: args.guardRace(await args.raceRun(deps.waitForDevServer(args.devUrl, 30_000)));
	if (!ready) args.failRun(devTimeoutMessage(args.devUrl ?? "", args.beforeDevCommand));
	const nativeDirPath = resolve(args.projectDir, "native");
	const nativeDir = (await exists(nativeDirPath, "dir")) ? nativeDirPath : undefined;
	args.children.runtime = await deps.spawnRuntime({
		entry: args.entryPath,
		projectDir: args.projectDir,
		configPath: resolve(args.projectDir, args.loadedPath),
		devUrl: args.devUrl,
		ignore: args.ignore,
		env: { ...bridgeEnv(args.devUrl, args.projectDir), ...testRuntimeEnv(process.env) },
		extensionFiles: args.extensionFiles,
		nativeDir,
	});
	args.children.launched = true;
	tee(args.children.runtime, "runtimeStderr", undefined);
	const runtime = args.children.runtime;
	const handshakePath = devHandshakePath(args.projectDir);
	const handshakeWork = Promise.race([
		deps.waitForHandshake(handshakePath, 30_000).then((handshake) => ({ handshake })),
		runtime.exited.then((code) => ({ exited: code })),
	]);
	const found = args.guardRace(await args.raceRun(handshakeWork));
	if ("exited" in found)
		args.failRun(`app exited (code ${found.exited}) before the bridge handshake appeared`);
	const handshake = (
		found as { handshake?: Awaited<ReturnType<TestSupervisorDeps["waitForHandshake"]>> }
	).handshake;
	if (handshake === undefined)
		args.failRun(`bridge handshake never appeared in 30s at ${handshakePath}`);
	const testFilePath = resolve(args.projectDir, args.testFileRel);
	if (!(await exists(testFilePath))) {
		args.failRun(`test file ${args.testFileRel} does not exist under ${args.projectDir}`);
	}
	const clientPath = args.guardRace(await args.raceRun(deps.clientPath(args.projectDir)));
	const runnerPath = args.guardRace(
		await args.raceRun(deps.writeRunnerEntry({ dir: evidence.dir, clientPath, testFilePath })),
	);
	const token = tokenForLabel(handshake, "main") ?? handshake.token ?? "";
	args.children.testChild = deps.spawnTestChild({
		runnerPath,
		cwd: args.projectDir,
		env: {
			...process.env,
			CRUST_TEST: "1",
			[DEV_HANDSHAKE_FILE_VAR]: handshakePath,
			CRUST_BRIDGE_URL: handshake.url,
			CRUST_BRIDGE_TOKEN: token,
		},
	});
	args.children.launched = true;
	tee(args.children.testChild, "testStderr", "testStdout");
}
