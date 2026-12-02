/** The config key reaches the plugin constructors, so an app can ask for one inherited variable. */

import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SIDECAR_MANIFEST } from "@/plugins/sidecar";
import { nativePlugins } from "@/runtime-plugins.ts";

const VAR = "CRUST_CONFIG_PASSTHROUGH";
const saved = process.env[VAR];
const savedDir = process.env.CRUST_SIDECARS_DIR;

type AnyPlugin = {
	name: string;
	commands: Record<string, (args: unknown, ctx?: unknown) => Promise<unknown> | unknown>;
};

afterEach(() => {
	if (saved === undefined) delete process.env[VAR];
	else process.env[VAR] = saved;
	if (savedDir === undefined) delete process.env.CRUST_SIDECARS_DIR;
	else process.env.CRUST_SIDECARS_DIR = savedDir;
});

async function settledShell(plugin: AnyPlugin, id: string): Promise<string> {
	const deadline = Date.now() + 4000;
	for (;;) {
		const out = (await plugin.commands.output?.({ id })) as {
			ok: true;
			stdout: string;
			exitCode: number | null;
		};
		if (out.exitCode !== null) return out.stdout;
		if (Date.now() > deadline) throw new Error("printenv did not exit");
		await Bun.sleep(10);
	}
}

test("shell and sidecar config sections pass the named variable to a real child", async () => {
	process.env[VAR] = "from-config";
	const dir = await mkdtemp(join(tmpdir(), "crust-config-env-"));
	try {
		await writeFile(join(dir, SIDECAR_MANIFEST), JSON.stringify(["tool"]));
		await writeFile(join(dir, "tool"), `#!/bin/sh\nprintf '%s\\n' "$${VAR}"\n`, {
			mode: 0o755,
		});
		process.env.CRUST_SIDECARS_DIR = dir;
		const plugins = (await nativePlugins([], undefined, {
			app: "land.jyz.config-env",
			shell: { allow: ["printenv"], envPassthrough: [VAR] },
			sidecar: { envPassthrough: [VAR] },
		})) as unknown as AnyPlugin[];
		const shell = plugins.find((plugin) => plugin.name === "shell");
		const sidecar = plugins.find((plugin) => plugin.name === "sidecar");
		if (shell === undefined || sidecar === undefined)
			throw new Error("nativePlugins did not register shell and sidecar");

		const spawned = (await shell.commands.spawn?.({ program: "printenv" })) as {
			ok: true;
			id: string;
		};
		expect(spawned.ok).toBe(true);
		expect((await settledShell(shell, spawned.id)).split("\n")).toContain(`${VAR}=from-config`);

		const events: string[] = [];
		const ctx = {
			emit: (event: string, data: unknown) => {
				if (event === "sidecar-stdout") events.push((data as { text: string }).text);
			},
		};
		const daemon = (await sidecar.commands.spawn?.({ name: "tool" }, ctx)) as {
			ok: true;
			id: string;
		};
		expect(daemon.ok).toBe(true);
		const deadline = Date.now() + 2000;
		while (!events.includes("from-config") && Date.now() < deadline) await Bun.sleep(10);
		expect(events).toContain("from-config");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}, 10000);
