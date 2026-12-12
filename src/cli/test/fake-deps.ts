/**
 * The fake supervisor a `crust test` suite runs against: a temp project, a
 * state record the tests read back, and a `TestSupervisorDeps` where every
 * effect is injected. Two suites import it (`command.test.ts` for the
 * supervisor's paths, `globals.test.ts` for the injected globals through a
 * real Bun child), so the fakes live once. Nothing here launches a GUI app,
 * signals a real process, or touches the screen.
 */

import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LoadedConfig } from "@/config";
import type { TestSupervisorDeps } from "./deps.ts";
import type { ChildHandle } from "./spawn.ts";

/** A client a real Bun child can import: the same two objects the runner entry injects. */
export const FAKE_CLIENT = `export async function connectTestApp() {
	return {
		drive: { click: async (selector) => ({ clicked: true, selector }) },
		capture: Object.assign(async (label) => ({ label, ok: true }), {
			waitForText: async () => ({ text: "hello crust" }),
			query: async () => ({ text: "hello crust" }),
		}),
	};
}
`;

/** A one-chunk stream, so a faked child's stderr/stdout is pumped like a real pipe. */
export function streamOf(text: string): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new TextEncoder().encode(text));
			controller.close();
		},
	});
}

/** A child that never exits and says one line on each stream. */
export function fakeChild(
	pid: number,
	exited: Promise<number>,
	stdout = "",
	stderr = "",
): ChildHandle {
	return {
		pid,
		exited,
		stdout: stdout === "" ? null : streamOf(stdout),
		stderr: stderr === "" ? null : streamOf(stderr),
		kill: () => undefined,
	};
}

/** What the tests read back: the calls made, the stderr, and the tunables. */
export interface FakeState {
	calls: string[];
	err: string[];
	config: Record<string, unknown>;
	testExit: Promise<number>;
	alive: (pid: number) => boolean;
	deadlineFires: boolean;
	spawns: number;
	runtimeEnv?: Record<string, string>;
	/** Resolve the whole-run deadline. The test child's spawn calls it. */
	fireDeadline: () => void;
}

export interface FakeProjectOptions {
	/** The user's test file body. Default prints one line. */
	testBody?: string;
	/** Run a real Bun child on the generated runner entry instead of the fake child. */
	realTestChild?: boolean;
	/** Where the generated entry imports the client from. Default a path that does not exist. */
	clientPath?: (root: string) => string;
	mutate?: (state: FakeState) => void;
}

/** A temp project, its fakes, and the state the assertions read. */
export async function fakeProject(options: FakeProjectOptions = {}): Promise<{
	root: string;
	state: FakeState;
	deps: Partial<TestSupervisorDeps>;
}> {
	const root = await mkdtemp(join(tmpdir(), "crust-test-command-"));
	await mkdir(join(root, "src"), { recursive: true });
	await writeFile(join(root, "src/main.ts"), "export {};\n", "utf8");
	await writeFile(join(root, "test.ts"), options.testBody ?? "console.log('fixture');\n", "utf8");
	const never = new Promise<number>(() => undefined);
	const state: FakeState = {
		calls: [],
		err: [],
		config: {
			app: { id: "crust-test-fixture", name: "Fixture", version: "0.0.0" },
			windows: [{ label: "main" }],
			dev: { url: "http://127.0.0.1:5173/" },
		},
		testExit: Promise.resolve(0),
		alive: () => false,
		deadlineFires: false,
		spawns: 0,
		fireDeadline: () => undefined,
	};
	options.mutate?.(state);
	let resolveDeadline: () => void = () => undefined;
	const deadlineWait = new Promise<void>((done) => {
		resolveDeadline = done;
	});
	state.fireDeadline = () => resolveDeadline();
	const deps: Partial<TestSupervisorDeps> = {
		captureFrontmost: async () => ({ name: "Ghostty", fullscreen: false }),
		restoreFocusVerified: async () => {
			state.calls.push("restore");
			return { restored: true, actual: "Ghostty" };
		},
		loadConfig: async () =>
			({ config: state.config, path: "crust.config.ts" }) as unknown as LoadedConfig,
		resolveBackendEntry: async (dir) => ({ path: join(dir, "src/main.ts"), explicit: false }),
		loadExtensions: async () => ({ files: [], loaded: [], extensions: [], errors: [] }),
		missingInstall: async () => undefined,
		spawnFrontend: () => {
			state.spawns++;
			return fakeChild(4100, never);
		},
		spawnRuntime: async (args) => {
			state.spawns++;
			state.runtimeEnv = args.env;
			state.calls.push("runtime");
			return fakeChild(4101, never, "", "runtime ready\n");
		},
		clientPath: async () => options.clientPath?.(root) ?? "/fake/client.ts",
		waitForDevServer: async () => true,
		waitForHandshake: async () => ({
			url: "http://127.0.0.1:45000/",
			token: "tok",
			tokens: { main: "tok" },
		}),
		now: () => new Date(2026, 11, 12, 14, 30, 22),
		pid: () => 4242,
		deadline: () =>
			state.deadlineFires
				? { wait: deadlineWait, cancel: () => undefined }
				: { wait: new Promise<void>(() => undefined), cancel: () => undefined },
		onSignal: () => () => undefined,
		writeOut: () => undefined,
		writeErr: (text) => void state.err.push(text),
		teardownIO: {
			signalGroup: (pid, signal) => void state.calls.push(`kill:${pid}:${signal}`),
			isAlive: (pid) => state.alive(pid),
			sleep: async () => undefined,
			graceMs: 10,
			settleMs: 10,
			pollMs: 5,
		},
	};
	if (!options.realTestChild) {
		deps.spawnTestChild = () => {
			state.spawns++;
			// A real deadline fires mid-test, not before the child exists.
			if (state.deadlineFires) state.fireDeadline();
			return fakeChild(4102, state.testExit, "test hello\n", "test warn\n");
		};
		deps.writeRunnerEntry = async (args) => join(args.dir, "runner.ts");
	}
	return { root, state, deps };
}

/** The one run directory a finished run left, and its manifest. */
export async function manifestOf(root: string): Promise<Record<string, unknown>> {
	const runs = await readdir(join(root, ".crust", "test"));
	if (runs.length !== 1) throw new Error(`expected one run directory, found ${runs.join(", ")}`);
	const dir = join(root, ".crust", "test", runs[0] as string);
	return JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Record<
		string,
		unknown
	>;
}

/** The run directory a finished run left. */
export async function runDirOf(root: string): Promise<string> {
	const runs = await readdir(join(root, ".crust", "test"));
	if (runs.length !== 1) throw new Error(`expected one run directory, found ${runs.join(", ")}`);
	return join(root, ".crust", "test", runs[0] as string);
}
