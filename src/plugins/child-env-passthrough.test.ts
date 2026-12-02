/**
 * `envPassthrough` as an attack surface, and the secret filter through every path that builds an env.
 * The validator gates config, but `childEnv` is also called directly (pty, sidecar, tests), so the
 * filter itself is what must hold — not only the path a config object happens to take.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { DEV_HANDSHAKE_FILE_VAR } from "../dev-handshake-path";
import { GUARD_TOKEN_VAR } from "../runtime-crash-guard-token";
import { BRIDGE_TOKEN_VAR } from "../vite";
import { CHILD_SECRET_VARS, childEnv, isChildSecret } from "./child-env";
import { shellHarness } from "./shell-fixture";

const TOKEN = "crust-passthrough-token";
const secrets = [BRIDGE_TOKEN_VAR, DEV_HANDSHAKE_FILE_VAR, GUARD_TOKEN_VAR];
const saved = new Map<string, string | undefined>();
const extras = [
	"CRUST_PS_PLAIN",
	"CRUST_PS_NEWLINE",
	"CRUST_PS_EMPTY",
	"CRUST_PS_EXPAND",
	"CRUST_PS_HUGE",
];
for (const key of [...secrets, ...extras]) saved.set(key, process.env[key]);

beforeEach(() => {
	for (const key of secrets) process.env[key] = `${TOKEN}-${key}`;
	process.env.CRUST_PS_PLAIN = "plain";
	process.env.CRUST_PS_NEWLINE = "line-one\nline-two";
	process.env.CRUST_PS_EMPTY = "";
	process.env.CRUST_PS_EXPAND = "$HOME:${PATH}:`id`";
	process.env.CRUST_PS_HUGE = "x".repeat(100_000);
});

afterEach(() => {
	for (const [key, value] of saved) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

describe("envPassthrough name handling", () => {
	test("every secret is a secret in every spelling it could be written in", () => {
		for (const name of CHILD_SECRET_VARS) {
			expect(isChildSecret(name)).toBe(true);
			expect(isChildSecret(name.toLowerCase())).toBe(true);
			expect(isChildSecret(name.toUpperCase())).toBe(true);
			// A name with a trailing space is not that name, so it must not be treated as one either:
			// the point is that folding is case-only, not that it loosens the match.
			expect(isChildSecret(`${name} `)).toBe(false);
		}
	});

	test("a case-variant of a secret is refused by name after folding, through childEnv", () => {
		for (const name of CHILD_SECRET_VARS) {
			for (const spelling of [name.toLowerCase(), name.toUpperCase()]) {
				const env = childEnv({}, [spelling]);
				expect(env[spelling]).toBeUndefined();
				const overlay = childEnv({ [spelling]: "overlay" });
				expect(overlay[spelling]).toBeUndefined();
			}
		}
	});

	test("a value containing a newline, an empty value and a $ expansion cross verbatim", () => {
		// A value is data, never a command line: `childEnv` copies the bytes it read, and an empty
		// value is still a present variable (a program can tell unset from empty).
		const env = childEnv({}, ["CRUST_PS_NEWLINE", "CRUST_PS_EMPTY", "CRUST_PS_EXPAND"]);
		expect(env.CRUST_PS_NEWLINE).toBe("line-one\nline-two");
		expect(env.CRUST_PS_EMPTY).toBe("");
		expect(env.CRUST_PS_EXPAND).toBe("$HOME:${PATH}:`id`");
	});

	test("a huge passthrough list and a huge value do not lose or mangle an entry", () => {
		const list = Array.from({ length: 500 }, (_, n) => `CRUST_PS_MISSING_${n}`);
		const env = childEnv({}, [...list, "CRUST_PS_HUGE"]);
		expect(env.CRUST_PS_HUGE).toHaveLength(100_000);
		// Names the runtime does not set are absent rather than present-and-empty.
		for (const key of list) expect(key in env).toBe(false);
	});
});

describe("a passthrough secret reaches no real child", () => {
	test("printenv shows no secret even when it is named, in any casing", async () => {
		const spellings = CHILD_SECRET_VARS.map((name) => name.toLowerCase());
		const h = await shellHarness({
			envPassthrough: [...CHILD_SECRET_VARS, ...spellings],
		});
		try {
			const out = await h.settled(await h.id({ program: "printenv" }));
			const lines = out.stdout.split("\n");
			for (const secret of secrets) {
				expect(lines).not.toContain(`${TOKEN}-${secret}`);
			}
			// The check that matters: no line in the child's whole environment carries the token.
			expect(lines.filter((line) => line.includes(TOKEN))).toEqual([]);
		} finally {
			await h.stop();
		}
	}, 10000);
});
