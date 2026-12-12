/**
 * The finish phase over fakes: a run that never activated must not pull the human back, and a
 * teardown that throws must leave that failure in the manifest instead of a clean-looking run.
 * Every effect is injected, so no UI process is signalled and no app is opened.
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEvidenceRun, EVIDENCE_STREAMS, type EvidenceRun } from "./evidence.ts";
import { fakeChild } from "./fake-deps.ts";
import { finishTestRun, type FinishArgs } from "./finish.ts";
import type { TestSupervisorDeps } from "./deps.ts";

/** One temp project and a real evidence run, so the manifest write is the real one. */
async function fixture(): Promise<{
	root: string;
	evidence: EvidenceRun;
	args: FinishArgs;
	restores: string[];
	reasons: string[];
}> {
	const root = await mkdtemp(join(tmpdir(), "crust-finish-"));
	const evidence = await createEvidenceRun(root, { now: new Date(0), pid: 4242 });
	const restores: string[] = [];
	const reasons: string[] = [];
	const deps = {
		restoreFocusVerified: async () => {
			restores.push("restore");
			return { restored: true, actual: "Ghostty" };
		},
		pid: () => 4242,
		now: () => new Date(1000),
		deadline: () => ({ wait: new Promise<void>(() => undefined), cancel: () => undefined }),
		writeErr: (text: string) => void reasons.push(text),
		teardownIO: {
			signalGroup: () => undefined,
			isAlive: () => false,
			sleep: async () => undefined,
			graceMs: 1,
			settleMs: 1,
			pollMs: 1,
		},
	} as unknown as TestSupervisorDeps;
	const args: FinishArgs = {
		deps,
		evidence,
		captured: { name: "Ghostty", fullscreen: false },
		launched: true,
		frontend: undefined,
		runtime: fakeChild(4101, new Promise(() => undefined)),
		testChild: fakeChild(4102, Promise.resolve(0)),
		pumps: [],
		config: undefined,
		policies: { activation: "never", space: "own" },
		startedAt: new Date(0),
		testFileRel: "test.ts",
		timedOut: false,
		failure: undefined,
		exitCode: 0,
	};
	return { root, evidence, args, restores, reasons };
}

async function manifestOf(evidence: EvidenceRun): Promise<Record<string, unknown>> {
	const text = await readFile(join(evidence.dir, EVIDENCE_STREAMS.manifest), "utf8");
	return JSON.parse(text) as Record<string, unknown>;
}

describe("finishTestRun", () => {
	test("a never-activating run skips the restore and records why", async () => {
		const { root, evidence, args, restores } = await fixture();
		try {
			const result = await finishTestRun(args);
			expect(result.exitCode).toBe(0);
			expect(restores).toEqual([]);
			expect((await manifestOf(evidence)).focus).toEqual({
				restored: true,
				skipped: "activation never does not take focus",
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("an always-activating run restores the captured app", async () => {
		const { root, evidence, args, restores } = await fixture();
		try {
			args.policies = { activation: "always", space: "own" };
			expect((await finishTestRun(args)).exitCode).toBe(0);
			expect(restores).toEqual(["restore"]);
			expect((await manifestOf(evidence)).focus).toEqual({
				restored: true,
				actual: "Ghostty",
			});
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a throwing teardown fails the run and the manifest says so", async () => {
		const { root, evidence, args, reasons } = await fixture();
		try {
			args.deps.teardownIO = {
				...args.deps.teardownIO,
				isAlive: () => {
					throw new Error("census broke");
				},
			};
			const result = await finishTestRun(args);
			expect(result.exitCode).toBe(1);
			expect(result.thrown).toBeInstanceOf(Error);
			expect(reasons.join("")).toContain("teardown failed: census broke");
			const manifest = await manifestOf(evidence);
			expect(manifest.exitCode).toBe(1);
			expect(String(manifest.error)).toContain("teardown failed: census broke");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
