/**
 * A spawned child can print its environment and the page reads child output. These tests pin the
 * explicit allowlist, the one secret-removal list, and the shared scrub at the real shell spawn site;
 * the sidecar site is covered in `sidecar-control.test.ts` with a captured spawner.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { DEV_HANDSHAKE_FILE_VAR } from "../dev-handshake-path";
import { GUARD_TOKEN_VAR } from "../runtime-crash-guard-token";
import { BRIDGE_TOKEN_VAR } from "../vite";
import { childEnv } from "./child-env";
import { shellHarness } from "./shell-fixture";

const TOKEN = "crust-child-env-test-token";
const secrets = [BRIDGE_TOKEN_VAR, DEV_HANDSHAKE_FILE_VAR, GUARD_TOKEN_VAR];
const saved = new Map<string, string | undefined>();
for (const key of secrets) saved.set(key, process.env[key]);

beforeEach(() => {
	for (const key of secrets) process.env[key] = `${TOKEN}-${key}`;
	process.env.CRUST_CHILD_ENV_EXTRA = "runtime-value";
});

afterEach(() => {
	for (const [key, value] of saved) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	delete process.env.CRUST_CHILD_ENV_EXTRA;
});

describe("childEnv", () => {
	test("copies only the allowlist plus named extras, without mutating process.env", () => {
		const env = childEnv({}, ["CRUST_CHILD_ENV_EXTRA"]);
		expect(env.PATH).toBe(process.env.PATH);
		expect(env.CRUST_CHILD_ENV_EXTRA).toBe("runtime-value");
		expect(env.CRUST_CHILD_ENV_UNLISTED).toBeUndefined();
		for (const key of secrets) expect(env[key]).toBeUndefined();
		expect(process.env[BRIDGE_TOKEN_VAR]).toBe(`${TOKEN}-${BRIDGE_TOKEN_VAR}`);
	});

	test("an overlay wins, but neither it nor passthrough can restore a secret", () => {
		const env = childEnv(
			{
				PATH: "/overlaid",
				[BRIDGE_TOKEN_VAR]: "overlay-token",
				CHILD_MARKER: "kept",
			},
			[...secrets, "CHILD_MARKER"],
		);
		expect(env.PATH).toBe("/overlaid");
		expect(env.CHILD_MARKER).toBe("kept");
		for (const key of secrets) expect(env[key]).toBeUndefined();
	});
});

describe("childEnv case folding and base identity", () => {
	test("a secret name is removed whatever case the caller wrote it in", () => {
		// Windows environment names are case-insensitive, so `crust_bridge_token` reaches the real
		// bridge token through `process.env`. The filter compared exact case, so the secret passed.
		for (const secret of secrets) process.env[secret.toLowerCase()] = `${TOKEN}-lower`;
		try {
			const lowered = secrets.map((name) => name.toLowerCase());
			const env = childEnv({}, lowered);
			for (const secret of [...secrets, ...lowered]) expect(env[secret]).toBeUndefined();
			const overlay = childEnv({ [lowered[0] ?? ""]: "overlay-lower" });
			expect(overlay[lowered[0] ?? ""]).toBeUndefined();
		} finally {
			for (const secret of secrets) delete process.env[secret.toLowerCase()];
		}
	});

	test("the base list carries identity and the agent socket", () => {
		// LOGNAME, SSH_AUTH_SOCK and USERPROFILE were missing, so an allowlisted git/ssh could not
		// reach the user's agent and a Windows child started with no profile directory.
		const keys = ["LOGNAME", "SSH_AUTH_SOCK", "USERPROFILE"];
		for (const key of keys) process.env[key] = `${TOKEN}-${key}`;
		try {
			const env = childEnv({});
			for (const key of keys) expect(env[key]).toBe(`${TOKEN}-${key}`);
			expect(env.CRUST_CHILD_ENV_UNLISTED).toBeUndefined();
		} finally {
			for (const key of keys) delete process.env[key];
		}
	});
});

describe("shell.spawn environment", () => {
	test("a real child inherits none of the secret list", async () => {
		const h = await shellHarness();
		try {
			const out = await h.settled(await h.id({ program: "printenv" }));
			for (const secret of secrets) {
				expect(out.stdout.split("\n")).not.toContain(`${TOKEN}-${secret}`);
			}
			expect(out.exitCode).toBe(0);
		} finally {
			await h.stop();
		}
	}, 10000);

	test("an app-named extra variable reaches a real child", async () => {
		const h = await shellHarness({
			envPassthrough: ["CRUST_CHILD_ENV_EXTRA"],
		});
		try {
			const out = await h.settled(await h.id({ program: "printenv" }));
			expect(out.stdout.split("\n")).toContain("CRUST_CHILD_ENV_EXTRA=runtime-value");
		} finally {
			await h.stop();
		}
	}, 10000);
});
