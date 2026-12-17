/**
 * The attacks the security review measured against `env`, each one performed against the real plugin and refused: `NODE_OPTIONS=--require /tmp/evil.js` turns any allowlisted program into an execution primitive, and `DYLD_*` replaces the loader's libraries.
 * The closing tests prove both halves: with the opt-in a benign variable reaches the child, and a refused loader name starts no child at all.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { readEnv } from "@/plugins/shell-env";
import { refusal, type ShellHarness, shellHarness } from "@/plugins/shell-fixture";

/** Startup-hook names the audit found missing: every dynamically linked child or interpreter start. */
const NEW_NAMES = [
	"LD_AUDIT",
	"GCONV_PATH",
	"PYTHONPATH",
	"PYTHONHOME",
	"JAVA_TOOL_OPTIONS",
	"JDK_JAVA_OPTIONS",
	"_JAVA_OPTIONS",
	"GIT_EXTERNAL_DIFF",
	"SSH_ASKPASS",
	"PHP_INI_SCAN_DIR",
	"LESSOPEN",
	"RUBYLIB",
	"PERL5LIB",
	"NODE_PATH",
	"PAGER",
	"MANPAGER",
	"GIT_PAGER",
	"EDITOR",
	"VISUAL",
] as const;

let h: ShellHarness;

beforeEach(async () => {
	h = await shellHarness();
});

afterEach(async () => {
	await h.stop();
});

describe("a page-supplied env", () => {
	test("is refused by default, before the program is looked up", async () => {
		const refused = refusal(
			await h.spawn({
				program: "echo",
				env: { NODE_OPTIONS: "--require /tmp/evil.js" },
			}),
		);
		expect(refused.code).toBe("env-not-allowed");
		expect(refused.message).toContain("createShellPlugin({ env: true })");
	});

	test("still refuses every injection name once the host opts in, naming it", async () => {
		const open = await shellHarness({ env: true });
		try {
			const names = [
				"NODE_OPTIONS",
				"BASH_ENV",
				"ENV",
				"GIT_EXEC_PATH",
				"GIT_SSH_COMMAND",
				"GIT_ASKPASS",
				"GIT_EDITOR",
				"GIT_SEQUENCE_EDITOR",
				"GIT_CONFIG_KEY_0",
				"GIT_CONFIG_VALUE_0",
				"PYTHONSTARTUP",
				"PERL5OPT",
				"RUBYOPT",
				"LD_PRELOAD",
				"DYLD_INSERT_LIBRARIES",
				"DYLD_LIBRARY_PATH",
				...NEW_NAMES,
			];
			for (const name of names) {
				const refused = refusal(
					await open.spawn({ program: "echo", env: { [name]: "x" } }),
				);
				expect(refused.code).toBe("env-not-allowed");
				expect(refused.message).toContain(JSON.stringify(name));
			}
		} finally {
			await open.stop();
		}
	});

	test("finding 3: lowercase spellings are refused too, because Windows names fold", async () => {
		const open = await shellHarness({ env: true });
		try {
			for (const name of [
				"node_options",
				"bash_env",
				"ld_preload",
				"dyld_insert_libraries",
				...NEW_NAMES.map((added) => added.toLowerCase()),
			]) {
				const refused = refusal(
					await open.spawn({ program: "echo", env: { [name]: "x" } }),
				);
				expect(refused.code).toBe("env-not-allowed");
				expect(refused.message).toContain(JSON.stringify(name));
			}
		} finally {
			await open.stop();
		}
	});

	test("a benign variable does reach the program when the host opts in", async () => {
		const open = await shellHarness({ env: true });
		try {
			const id = await open.id({
				program: "printenv",
				args: ["CRUST_TEST_VALUE"],
				env: { CRUST_TEST_VALUE: "reached" },
			});
			expect((await open.settled(id)).stdout).toBe("reached");
		} finally {
			await open.stop();
		}
	});

	test("readEnv refuses every new name and its lowercase spelling by name", () => {
		for (const name of NEW_NAMES) {
			for (const spelling of [name, name.toLowerCase()]) {
				const plan = readEnv({ [spelling]: "x" }, true);
				expect(plan.ok).toBe(false);
				if (!plan.ok) {
					expect(plan.code).toBe("env-not-allowed");
					expect(plan.message).toContain(JSON.stringify(spelling));
				}
			}
		}
	});

	test("a blocked loader name never reaches a spawned child", async () => {
		const open = await shellHarness({ env: true });
		try {
			const refused = refusal(
				await open.spawn({
					program: "printenv",
					args: ["LD_AUDIT"],
					env: { CRUST_TEST_VALUE: "reached", LD_AUDIT: "x" },
				}),
			);
			expect(refused.code).toBe("env-not-allowed");
			expect(refused.message).toContain('"LD_AUDIT"');
			const listed = await open.call<{ ok: true; ids: string[] }>("list", {});
			expect(listed.ids).toHaveLength(0);
		} finally {
			await open.stop();
		}
	});
});
