/**
 * Finding A: `sidecar.envPassthrough` was typed, validated, given a factory and never passed by
 * `runtime.ts`, so the key was silently inert. The one test that covered it built `nativePlugins` by
 * hand, which is exactly the call site that was wrong — so it proved nothing about an app.
 *
 * These tests go through the production hand-off, `nativePluginOptions`, and then spawn a real child
 * with what it produced.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { validateConfig, type CrustConfig } from "@/config";
import { SIDECAR_MANIFEST } from "@/plugins/sidecar";
import { nativePluginOptions } from "@/runtime-native-options.ts";
import { nativePlugins } from "@/runtime-plugins.ts";

const VAR = "CRUST_SIDECAR_RUNTIME_PASSTHROUGH";
const saved = process.env[VAR];
const savedDir = process.env.CRUST_SIDECARS_DIR;

type AnyPlugin = {
	name: string;
	commands: Record<string, (args: unknown, ctx?: unknown) => Promise<unknown> | unknown>;
};

const config: CrustConfig = {
	app: { id: "land.jyz.sidecar-env", name: "sidecar env", version: "0.0.0" },
	windows: [{ label: "main", url: "/" }],
	sidecar: { envPassthrough: [VAR] },
};

/** A declared sidecar whose only output is the variable under test. */
async function sidecarDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-sidecar-runtime-"));
	await writeFile(join(dir, SIDECAR_MANIFEST), JSON.stringify(["tool"]));
	await writeFile(join(dir, "tool"), `#!/bin/sh\nprintf '%s\\n' "$${VAR}"\n`, { mode: 0o755 });
	return dir;
}

afterEach(() => {
	if (saved === undefined) delete process.env[VAR];
	else process.env[VAR] = saved;
	if (savedDir === undefined) delete process.env.CRUST_SIDECARS_DIR;
	else process.env.CRUST_SIDECARS_DIR = savedDir;
});

test("the runtime's own options carry the sidecar section, and a real child sees the variable", async () => {
	// The section survives config validation, which is what an app author's file goes through.
	expect(validateConfig(config).sidecar).toEqual({ envPassthrough: [VAR] });
	// And it survives the one translation `startApp` performs. Without the `sidecar` key here the
	// plugin is built with `{}` and the spawn below prints an empty line.
	const options = nativePluginOptions(config);
	expect(options.sidecar).toEqual({ envPassthrough: [VAR] });

	process.env[VAR] = "from-runtime";
	const dir = await sidecarDir();
	process.env.CRUST_SIDECARS_DIR = dir;
	try {
		const plugins = (await nativePlugins([], undefined, options)) as unknown as AnyPlugin[];
		const sidecar = plugins.find((plugin) => plugin.name === "sidecar");
		if (sidecar === undefined) throw new Error("nativePlugins did not register sidecar");

		const lines: string[] = [];
		const ctx = {
			emit: (event: string, data: unknown) => {
				if (event === "sidecar-stdout") lines.push((data as { text: string }).text);
			},
		};
		const spawned = (await sidecar.commands.spawn?.({ name: "tool" }, ctx)) as {
			ok: true;
			id: string;
		};
		expect(spawned.ok).toBe(true);
		const deadline = Date.now() + 4000;
		while (lines.length === 0 && Date.now() < deadline) await Bun.sleep(10);
		expect(lines.join("\n").trim()).toBe("from-runtime");
		await sidecar.commands.kill?.({ id: spawned.id });
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}, 15000);

test("with no sidecar section the runtime passes none, so nothing is inherited", () => {
	const bare: CrustConfig = {
		app: { id: "land.jyz.sidecar-env-none", name: "none", version: "0.0.0" },
		windows: [{ label: "main", url: "/" }],
	};
	expect(nativePluginOptions(bare).sidecar).toBeUndefined();
});
