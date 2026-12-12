/**
 * The supervisor's own paths over fakes: a refusal with no dev runtime, the
 * `--seconds` deadline, a survivor after teardown, and a passing run's
 * evidence. Nothing here launches a GUI app or signals a real process; the
 * injected globals are proved separately in `globals.test.ts`.
 */
import { describe, expect, test } from "bun:test";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { runTestCommand } from "./command.ts";
import { fakeProject, manifestOf, runDirOf } from "./fake-deps.ts";

describe("crust test supervisor", () => {
	test("a run with no dev.url refuses by name, saying a driven run needs the dev runtime", async () => {
		const { root, state, deps } = await fakeProject({
			mutate: (s) => {
				s.config = { app: s.config.app, windows: [{ label: "main" }] };
			},
		});
		try {
			expect(await runTestCommand({ dir: root }, deps)).toBe(1);
			expect(state.err.join("")).toContain("a driven run needs the dev runtime");
			expect(state.err.join("")).toContain("dev.url");
			expect(state.spawns).toBe(0);
			// Nothing launched, so no restore was attempted: a focus change that never
			// happened must not be "fixed" by activating an app.
			expect(state.calls).not.toContain("restore");
			expect((await manifestOf(root)).focus).toEqual({
				restored: true,
				skipped: "no child launched",
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("--seconds expiry tears down and exits 1 naming the timeout", async () => {
		const { root, state, deps } = await fakeProject({
			mutate: (s) => {
				s.deadlineFires = true;
				s.testExit = new Promise<number>(() => undefined);
			},
		});
		try {
			expect(await runTestCommand({ dir: root, seconds: 5 }, deps)).toBe(1);
			expect(state.err.join("")).toContain("timed out");
			expect(state.err.join("")).toContain("timeout");
			expect(state.err.join("")).toContain("evidence");
			// Kill, reap, restore: the test child first, then the runtime group.
			expect(state.calls).toContain("kill:4102:SIGTERM");
			expect(state.calls.at(-1)).toBe("restore");
			const manifest = await manifestOf(root);
			expect(manifest.timedOut).toBe(true);
			expect(manifest.exitCode).toBe(1);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a survivor after teardown fails the run and names the pid", async () => {
		const { root, state, deps } = await fakeProject({
			mutate: (s) => {
				s.alive = (pid) => pid === 4101;
			},
		});
		try {
			expect(await runTestCommand({ dir: root }, deps)).toBe(1);
			expect(state.err.join("")).toContain("4101");
			expect(state.calls).toContain("kill:4101:SIGKILL");
			const manifest = await manifestOf(root);
			expect(manifest.survivors).toEqual([4101]);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a passing run keeps evidence with the manifest and the three streams", async () => {
		const { root, state, deps } = await fakeProject();
		try {
			expect(await runTestCommand({ dir: root }, deps)).toBe(0);
			expect(state.runtimeEnv?.CRUST_TEST).toBe("1");
			expect(state.runtimeEnv?.CRUST_TESTING_ACTIVATION).toBe("never");
			expect(state.runtimeEnv?.CRUST_TESTING_SPACE).toBe("own");
			const manifest = await manifestOf(root);
			expect(manifest.exitCode).toBe(0);
			expect(manifest.pids).toMatchObject({ supervisor: 4242, runtime: 4101, test: 4102 });
			const dir = await runDirOf(root);
			expect(await readFile(join(dir, "test.stdout.log"), "utf8")).toContain("test hello");
			expect(await readFile(join(dir, "test.stderr.log"), "utf8")).toContain("test warn");
			expect(await readFile(join(dir, "runtime.stderr.log"), "utf8")).toContain(
				"runtime ready",
			);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
