/**
 * The dev bridge token is a non-seeding document token, but a spawned child can print its environment
 * and the page can read child output. These tests pin the shared scrub at both the helper and the real
 * shell spawn site; the sidecar site is covered in `sidecar-control.test.ts` with a captured spawner.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { BRIDGE_TOKEN_VAR } from "../vite";
import { childEnv } from "./child-env";
import { shellHarness } from "./shell-fixture";

const TOKEN = "crust-child-env-test-token";
const previous = process.env[BRIDGE_TOKEN_VAR];

function setToken(): void {
	process.env[BRIDGE_TOKEN_VAR] = TOKEN;
}

function restoreToken(): void {
	if (previous === undefined) delete process.env[BRIDGE_TOKEN_VAR];
	else process.env[BRIDGE_TOKEN_VAR] = previous;
}

beforeEach(setToken);
afterEach(restoreToken);

describe("childEnv", () => {
	test("copies the runtime environment but drops the bridge token, without mutating process.env", () => {
		const env = childEnv({ CHILD_ENV_MARKER: "kept" });
		expect(env.CHILD_ENV_MARKER).toBe("kept");
		expect(env[BRIDGE_TOKEN_VAR]).toBeUndefined();
		expect(process.env[BRIDGE_TOKEN_VAR]).toBe(TOKEN);
	});

	test("an overlay cannot put the token back, while its other values still win", () => {
		const env = childEnv({ PATH: "/overlaid", [BRIDGE_TOKEN_VAR]: "overlay-token" });
		expect(env.PATH).toBe("/overlaid");
		expect(env[BRIDGE_TOKEN_VAR]).toBeUndefined();
	});
});

describe("shell.spawn environment", () => {
	test("a real child does not inherit CRUST_BRIDGE_TOKEN", async () => {
		const h = await shellHarness();
		try {
			const out = await h.settled(await h.id({ program: "printenv" }));
			expect(out.stdout.split("\n")).not.toContain(TOKEN);
			expect(out.exitCode).toBe(0);
		} finally {
			await h.stop();
		}
	}, 10000);
});
