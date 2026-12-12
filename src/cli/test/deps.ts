/**
 * The outside world `crust test` touches, as one injectable deps object, plus
 * the small pure helpers (env overlay, effective policies, handshake poll)
 * that need no process at all. The defaults are the real implementations;
 * tests pass fakes for every field they exercise, so no test launches a GUI
 * app, signals a real process, or touches the screen.
 */

import { join } from "node:path";
import { loadConfig, type LoadedConfig } from "@/config";
import type { TestingConfig } from "@/config/types-testing.ts";
import { extensionErrorLines, loadProjectExtensions } from "@/extensions/project.ts";
import type { LoadedExtensions } from "@/extensions/load.ts";
import { resolveTestingActivation } from "@/plugins/activation-policy.ts";
import { resolveTestingSpace } from "@/plugins/space-policy.ts";
import { readHandshake, tokenForLabel, type TestHandshake } from "@/test/connect.ts";
import { devBackendEntry } from "../dev.ts";
import { waitForDevServer } from "../dev/frontend.ts";
import type { RuntimeOptions } from "../dev/spawn.ts";
import { projectCrustRoot } from "../framework.ts";
import { missingInstall, type CliOptions } from "../util.ts";
import {
	captureFrontmost,
	restoreFocusVerified,
	type Frontmost,
	type RestoreResult,
} from "./focus.ts";
import { writeTestRunnerEntry } from "./runner-entry.ts";
import {
	spawnFrontendProcess,
	spawnRuntimeProcess,
	spawnTestChildProcess,
	type ChildHandle,
} from "./spawn.ts";
import type { TeardownIO } from "./teardown.ts";

export { extensionErrorLines };

/** The options `crust test` adds to the shared CLI options. */
export interface TestCommandOptions extends CliOptions {
	/** Whole-run deadline in seconds. Default 120. */
	seconds?: number;
	/** The test file, as named positionally. Default `test.ts`. */
	testFile?: string;
}

/** The signals that interrupt a run and take the same teardown path as a verdict. */
export const SIGNAL_NAMES = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** A failure already printed and counted: stops the flow, never escapes `runTestCommand`. */
export class RunFailure extends Error {}

/** The env overlay the runtime child gets: a test run that never takes focus and never takes the human's Space, over whatever the shell already had. */
export function testRuntimeEnv(base: Record<string, string | undefined>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(base)) if (value !== undefined) env[key] = value;
	env.CRUST_TEST = "1";
	env.CRUST_TESTING_ACTIVATION = "never";
	env.CRUST_TESTING_SPACE = "own";
	return env;
}

/** The policies the runtime child runs under: config `"always"` is the one activation opt-in; the env layer downgrades the rest, space falls to `current` off darwin. */
export function effectiveTestPolicies(
	testing: TestingConfig | undefined,
	platform: string = process.platform,
): { activation: string; space: string } {
	return {
		activation: resolveTestingActivation(testing?.activation, "never", true),
		space: resolveTestingSpace(testing?.space, "own", platform, true) ?? "current",
	};
}

/** Poll the handshake file until it parses with a token, or the bound passes. */
export async function waitForHandshakePath(
	path: string,
	timeoutMs: number,
	sleep: (ms: number) => Promise<void> = (ms) => Bun.sleep(ms),
): Promise<TestHandshake | undefined> {
	const deadlineMs = Date.now() + timeoutMs;
	for (;;) {
		const handshake = readHandshake(path);
		if (handshake !== undefined && tokenForLabel(handshake, undefined)) return handshake;
		if (Date.now() >= deadlineMs) return undefined;
		await sleep(50);
	}
}

/** One raced outcome: the work, the whole-run deadline, or a terminating signal. */
export type TestRace<T> =
	{ kind: "work"; value: T } | { kind: "timeout" } | { kind: "signal"; signal: string };
/** Race a promise against the run's deadline and interrupt signal. */
export type RaceRun = <T>(work: Promise<T>) => Promise<TestRace<T>>;
/** Unwrap a race, turning timeout and signal into the run's named failures. */
export type GuardRace = <T>(race: TestRace<T>) => T;
/** Print a named failure, count it, and stop the launch. */
export type FailRun = (message: string) => never;

/** Everything the supervisor touches in the outside world, injectable for fake-IO tests. */
export interface TestSupervisorDeps {
	captureFrontmost(): Promise<Frontmost | undefined>;
	restoreFocusVerified(
		target: Frontmost,
		options?: { activated?: boolean },
	): Promise<RestoreResult>;
	loadConfig(options: { dir: string; configPath?: string }): Promise<LoadedConfig>;
	resolveBackendEntry(
		dir: string,
		entry?: string,
	): Promise<{ path: string; explicit: boolean } | undefined>;
	loadExtensions(options: {
		projectDir: string;
		names?: readonly string[];
	}): Promise<LoadedExtensions>;
	missingInstall(dir: string): Promise<string | undefined>;
	spawnFrontend(args: {
		beforeDevCommand: string;
		cwd: string;
		env: Record<string, string | undefined>;
	}): ChildHandle;
	spawnRuntime(args: RuntimeOptions): Promise<ChildHandle>;
	spawnTestChild(args: {
		runnerPath: string;
		cwd: string;
		env: Record<string, string | undefined>;
	}): ChildHandle;
	writeRunnerEntry(args: {
		dir: string;
		clientPath: string;
		testFilePath: string;
	}): Promise<string>;
	clientPath(projectDir: string): Promise<string>;
	waitForDevServer(url: string, timeoutMs: number): Promise<boolean>;
	waitForHandshake(path: string, timeoutMs: number): Promise<TestHandshake | undefined>;
	now(): Date;
	pid(): number;
	deadline(ms: number): { wait: Promise<void>; cancel(): void };
	onSignal(signal: string, listener: () => void): () => void;
	writeOut(text: string): void;
	writeErr(text: string): void;
	teardownIO?: Partial<TeardownIO>;
}

/** The real implementations. A test overrides only the fields it exercises. */
export function defaultDeps(): TestSupervisorDeps {
	return {
		captureFrontmost: () => captureFrontmost(),
		restoreFocusVerified: (target, options) => restoreFocusVerified(target, options),
		loadConfig: (options) => loadConfig(options),
		resolveBackendEntry: (dir, entry) => devBackendEntry(dir, entry),
		loadExtensions: (options) => loadProjectExtensions(options),
		missingInstall: (dir) => missingInstall(dir),
		spawnFrontend: (args) => spawnFrontendProcess(args),
		spawnRuntime: (args) => spawnRuntimeProcess(args),
		spawnTestChild: (args) => spawnTestChildProcess(args),
		writeRunnerEntry: (args) =>
			writeTestRunnerEntry(args.dir, args.clientPath, args.testFilePath),
		clientPath: async (projectDir) =>
			join(await projectCrustRoot(projectDir), "src/test/index.ts"),
		waitForDevServer: (url, timeoutMs) => waitForDevServer(url, timeoutMs),
		waitForHandshake: (path, timeoutMs) => waitForHandshakePath(path, timeoutMs),
		now: () => new Date(),
		pid: () => process.pid,
		deadline: (ms) => {
			let resolveWait: () => void = () => undefined;
			const wait = new Promise<void>((done) => {
				resolveWait = done;
			});
			const armed = setTimeout(() => resolveWait(), ms);
			return { wait, cancel: () => clearTimeout(armed) };
		},
		onSignal: (signal, listener) => {
			process.on(signal, listener);
			return () => void process.removeListener(signal, listener);
		},
		writeOut: (text) => void process.stdout.write(text),
		writeErr: (text) => void process.stderr.write(text),
	};
}
