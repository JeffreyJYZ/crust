/**
 * The test run's runtime must lead its own process group, or teardown's `kill(-pid)` reaches
 * nothing and whatever the runtime spawned outlives the census. The dev spawn helper is mocked,
 * so this proves the options passed and launches nothing.
 */
import { describe, expect, mock, test } from "bun:test";

let seen: Record<string, unknown> | undefined;
mock.module("../dev/spawn.ts", () => ({
	spawnRuntime: async (options: Record<string, unknown>) => {
		seen = options;
		return {
			pid: 4101,
			exited: Promise.resolve(0),
			stdout: null,
			stderr: null,
			kill: () => undefined,
		};
	},
}));

const { spawnRuntimeProcess } = await import("./spawn.ts");

describe("the runtime child", () => {
	test("spawns detached, with stdio piped for evidence", async () => {
		const child = await spawnRuntimeProcess({
			entry: "/p/src/main.ts",
			projectDir: "/p",
			configPath: "/p/crust.config.ts",
		});
		expect(child.pid).toBe(4101);
		expect(seen?.detached).toBe(true);
		expect(seen?.stdio).toEqual(["inherit", "pipe", "pipe"]);
	});
});
