/** The third launch path uses the same explicit environment as shell and sidecar. */

import { describe, expect, test } from "bun:test";

import { DEV_HANDSHAKE_FILE_VAR } from "../dev-handshake-path";
import { BRIDGE_TOKEN_VAR } from "../vite";
import { createPtyPlugin } from "./pty";
import { fakePty } from "./pty-fake";

function open(extra: { envPassthrough?: readonly string[] } = {}): Record<string, string> {
	const fake = fakePty();
	const plugin = createPtyPlugin({ shell: "/bin/sh", ...extra }, "darwin", fake.backend);
	const answer = plugin.commands.open({ cols: 80, rows: 24 }, { emit: () => {} });
	if (!answer.ok) throw new Error(JSON.stringify(answer));
	return fake.requests[0]!.env as Record<string, string>;
}

describe("pty.open environment", () => {
	test("a terminal inherits no dev token, handshake path or unlisted variable", () => {
		const saved = process.env[BRIDGE_TOKEN_VAR];
		const savedHandshake = process.env[DEV_HANDSHAKE_FILE_VAR];
		process.env[BRIDGE_TOKEN_VAR] = "pty-token";
		process.env[DEV_HANDSHAKE_FILE_VAR] = "/tmp/pty-secret.json";
		process.env.CRUST_PTY_UNLISTED = "must-not-cross";
		try {
			const env = open();
			expect(env[BRIDGE_TOKEN_VAR]).toBeUndefined();
			expect(env[DEV_HANDSHAKE_FILE_VAR]).toBeUndefined();
			expect(env.CRUST_PTY_UNLISTED).toBeUndefined();
			expect(env.TERM).toBe("xterm-256color");
			expect(env.PATH).toBe(process.env.PATH);
		} finally {
			if (saved === undefined) delete process.env[BRIDGE_TOKEN_VAR];
			else process.env[BRIDGE_TOKEN_VAR] = saved;
			if (savedHandshake === undefined) delete process.env[DEV_HANDSHAKE_FILE_VAR];
			else process.env[DEV_HANDSHAKE_FILE_VAR] = savedHandshake;
			delete process.env.CRUST_PTY_UNLISTED;
		}
	});

	test("an app-named extra reaches the terminal", () => {
		const saved = process.env.CRUST_PTY_EXTRA;
		process.env.CRUST_PTY_EXTRA = "from-runtime";
		try {
			expect(open({ envPassthrough: ["CRUST_PTY_EXTRA"] }).CRUST_PTY_EXTRA).toBe(
				"from-runtime",
			);
		} finally {
			if (saved === undefined) delete process.env.CRUST_PTY_EXTRA;
			else process.env.CRUST_PTY_EXTRA = saved;
		}
	});
});
