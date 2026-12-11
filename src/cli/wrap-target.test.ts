/**
 * Where a `crust wrap` scaffold lands. The rule is pure, so every case is one call; the last two
 * tests run the real command in a scratch directory, because the rule is only worth anything if
 * `wrap.ts` reads it and the `next:` hint agrees with the target.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runCommand } from "../../scripts/e2e-harness.ts";
import { wrapTarget, type WrapTargetInput } from "./wrap-target.ts";

const CWD = "/work/battle-draw";
/** The host the CLI tests wrap, matching the URL they pass, and never fetched: `.invalid` resolves nowhere. */
const HOST = "example.invalid";

/** The shipped CLI entry, so these cases move through the same argv path a user does. */
const CLI = join(import.meta.dir, "index.ts");

/** Scratch dirs, removed after each test whether it passed or threw. */
const scratch: string[] = [];

afterEach(async () => {
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A bare `crust wrap <url>` in `CWD`, with `--dir` defaulted by the CLI as it always is. */
function bare(overrides: Partial<WrapTargetInput> = {}): WrapTargetInput {
	return { dir: CWD, dirGiven: false, host: HOST, cwd: CWD, cwdEmpty: true, ...overrides };
}

describe("wrapTarget", () => {
	test("an empty current directory is the scaffold itself", () => {
		// The bug this rule exists for: the app is the folder you are already in, not a folder in it.
		expect(wrapTarget(bare())).toBe(CWD);
	});

	test("an empty current directory with --dir still nests the host", () => {
		// An explicit --dir is a parent directory, even when it names the current one.
		expect(wrapTarget(bare({ dir: CWD, dirGiven: true }))).toBe(join(CWD, HOST));
		expect(wrapTarget(bare({ dir: "/work", dirGiven: true }))).toBe(join("/work", HOST));
	});

	test("a non-empty current directory gets the host subdirectory", () => {
		expect(wrapTarget(bare({ cwdEmpty: false }))).toBe(join(CWD, HOST));
	});

	test("a non-empty current directory with --name uses the name", () => {
		expect(wrapTarget(bare({ cwdEmpty: false, name: "battle-draw" }))).toBe(
			join(CWD, "battle-draw"),
		);
	});

	test("--name wins in an empty directory too, and --dir combines with it", () => {
		expect(wrapTarget(bare({ name: "battle-draw" }))).toBe(join(CWD, "battle-draw"));
		expect(wrapTarget(bare({ dir: "/work", dirGiven: true, name: "battle-draw" }))).toBe(
			join("/work", "battle-draw"),
		);
	});

	test("a blank --name falls back to the host without landing in place", () => {
		expect(wrapTarget(bare({ name: "   " }))).toBe(join(CWD, HOST));
	});
});

describe("the command uses that rule", () => {
	const wrapInto = (
		cwd: string,
	): Promise<{ code: number | null; stdout: string; stderr: string }> =>
		runCommand([process.execPath, CLI, "wrap", "https://example.invalid"], cwd, {
			timeoutMs: 60_000,
		});

	test("an empty current directory is the app, and the hint omits cd", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-"));
		scratch.push(dir);
		const run = await wrapInto(dir);
		expect([run.code]).toEqual([0]);
		// The app is the folder the command ran in: no `<host>/` wrapper around it.
		expect(await Bun.file(join(dir, "package.json")).exists()).toBe(true);
		expect(await Bun.file(join(dir, HOST, "package.json")).exists()).toBe(false);
		// A `cd` into the directory it already ran in is a no-op that reads like a move.
		expect(run.stdout).not.toContain("  cd ");
		expect(run.stdout).toContain("bun install");
	});

	test("a non-empty current directory nests the host and keeps its file", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-"));
		scratch.push(dir);
		await Bun.write(join(dir, "README.md"), "mine\n");
		const run = await wrapInto(dir);
		expect([run.code]).toEqual([0]);
		expect(await Bun.file(join(dir, HOST, "package.json")).exists()).toBe(true);
		expect(await Bun.file(join(dir, "README.md")).text()).toBe("mine\n");
		// macOS resolves `/var` to `/private/var`, and the child's own cwd is the resolved one.
		expect(run.stdout).toContain(`cd ${join(await realpath(dir), HOST)}`);
	});

	test("a non-empty target refusal still names the directory it refused", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-"));
		scratch.push(dir);
		// A current directory holding the finished app is not empty, so the same command again
		// refuses the `<host>` target by name rather than scaffolding over it.
		await Bun.write(join(dir, "README.md"), "mine\n");
		expect((await wrapInto(dir)).code).toBe(0);
		const again = await wrapInto(dir);
		expect([again.code]).toEqual([1]);
		expect(again.stderr).toContain(join(await realpath(dir), HOST));
		expect(again.stderr).toContain("is not empty");
	});
});
