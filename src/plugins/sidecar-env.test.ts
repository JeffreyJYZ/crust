/** The sidecar spawn site: explicit cwd, explicit environment, one secret-removal list. */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BRIDGE_TOKEN_VAR } from "../vite";
import { createSidecarPlugin } from "./sidecar";
import { fakeSidecar } from "./sidecar-fake";

let root: string;
let fake = fakeSidecar();

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "crust-sidecar-env-"));
	await writeFile(join(root, "tool"), "", { mode: 0o644 });
	fake = fakeSidecar();
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

function capture(): {
	read: () => Record<string, string> | undefined;
	restore: () => void;
} {
	const original = fake.spawn;
	let env: Record<string, string> | undefined;
	fake.spawn = (cmd, options) => {
		env = options.env;
		return original(cmd, options);
	};
	return { read: () => env, restore: () => void (fake.spawn = original) };
}

const spawn = async (extra: { envPassthrough?: readonly string[] } = {}): Promise<void> => {
	const p = createSidecarPlugin({
		names: ["tool"],
		dir: root,
		spawn: fake.spawn,
		...extra,
	});
	const table = p.commands as unknown as Record<
		string,
		(a: unknown, c: unknown) => Promise<unknown>
	>;
	await table.spawn?.({ name: "tool" }, { emit: () => {} });
};

describe("sidecar spawn options", () => {
	test("a spawn runs in the declared binary's directory", async () => {
		const original = fake.spawn;
		let cwd: string | undefined;
		fake.spawn = (cmd, options) => {
			cwd = options.cwd;
			return original(cmd, options);
		};
		try {
			await spawn();
			expect(cwd).toBe(root);
		} finally {
			fake.spawn = original;
		}
	});

	test("the child environment drops secrets and unlisted variables", async () => {
		const env = capture();
		const saved = process.env[BRIDGE_TOKEN_VAR];
		process.env[BRIDGE_TOKEN_VAR] = "crust-sidecar-token";
		process.env.CRUST_SIDECAR_UNLISTED = "must-not-cross";
		try {
			await spawn();
			expect(env.read()?.[BRIDGE_TOKEN_VAR]).toBeUndefined();
			expect(env.read()?.CRUST_DEV_FILE).toBeUndefined();
			expect(env.read()?.CRUST_SIDECAR_UNLISTED).toBeUndefined();
			expect(env.read()?.PATH).toBe(process.env.PATH);
		} finally {
			if (saved === undefined) delete process.env[BRIDGE_TOKEN_VAR];
			else process.env[BRIDGE_TOKEN_VAR] = saved;
			delete process.env.CRUST_SIDECAR_UNLISTED;
			env.restore();
		}
	});

	test("an app-named extra variable is passed through", async () => {
		const env = capture();
		const saved = process.env.CRUST_SIDECAR_EXTRA;
		process.env.CRUST_SIDECAR_EXTRA = "from-runtime";
		try {
			await spawn({ envPassthrough: ["CRUST_SIDECAR_EXTRA"] });
			expect(env.read()?.CRUST_SIDECAR_EXTRA).toBe("from-runtime");
		} finally {
			if (saved === undefined) delete process.env.CRUST_SIDECAR_EXTRA;
			else process.env.CRUST_SIDECAR_EXTRA = saved;
			env.restore();
		}
	});
});
