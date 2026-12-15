/**
 * Finding 7's darwin half, pinned: a C unit that will not compile must never reach a page as a
 * fabricated battery reading or idle time. `powerUnit()` is module-level and not injectable, so the
 * refusal is forced in a child with an isolated cache whose verified source entry holds foreign C.
 */

import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const POWER_MODULE = join(import.meta.dir, "power.ts");
const NATIVE_SOURCE = join(import.meta.dir, "..", "..", "native-source.ts");

const CHILD = [
	`import { mkdirSync, writeFileSync } from "node:fs";`,
	`import { join } from "node:path";`,
	`import { nativeSourcePath } from ${JSON.stringify(NATIVE_SOURCE)};`,
	`const mod = await import(${JSON.stringify(POWER_MODULE)});`,
	`const dir = join(process.env.XDG_CACHE_HOME, "crust", "native");`,
	`mkdirSync(dir, { recursive: true, mode: 0o700 });`,
	`writeFileSync(nativeSourcePath("crust-power", mod.powerSource, dir), "int broken(void) {", { mode: 0o600 });`,
	`const adapter = mod.darwinPowerAdapter();`,
	`process.stdout.write(JSON.stringify({ state: adapter.state(), idle: adapter.idleSeconds() }));`,
].join("\n");

describe("darwin power adapter with no compilable unit", () => {
	test("state and idleSeconds carry available:false and the same compile reason", async () => {
		const root = await mkdtemp(join(tmpdir(), "crust-power-unavailable-"));
		try {
			const script = join(root, "child.ts");
			await writeFile(script, CHILD, "utf8");
			const child = Bun.spawn({
				cmd: [process.execPath, script],
				env: { ...process.env, XDG_CACHE_HOME: root },
				stdout: "pipe",
				stderr: "pipe",
			});
			const [out, err, code] = await Promise.all([
				new Response(child.stdout).text(),
				new Response(child.stderr).text(),
				child.exited,
			]);
			if (code !== 0) throw new Error(`child exited ${code}: ${err}`);
			const { state, idle } = JSON.parse(out.trim()) as {
				state: Record<string, unknown>;
				idle: Record<string, unknown>;
			};
			expect(state).toMatchObject({
				onAc: false,
				batteryPercent: null,
				lowPowerMode: false,
				available: false,
			});
			expect(state.reason).toContain("the power C unit did not compile:");
			expect(state.reason).toContain("does not match the shipped source");
			expect(idle).toEqual({ available: false, reason: state.reason });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
