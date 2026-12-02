import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "./build";

/**
 * A declared sidecar that vanishes between config validation and the copy makes the build throw
 * **after** the `.app` was renamed into place, so the old behaviour left a complete-looking bundle
 * whose sidecar is absent — exactly what `crust package` would then pack and ship. Assert the
 * on-disk state, not the message.
 */

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("buildApp cleans up when a sidecar copy fails", () => {
	test("a missing sidecar leaves neither the bundle nor the binary behind", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-build-cleanup-"));
		roots.push(dir);
		const entry = join(dir, "main.ts");
		await writeFile(entry, "export default 1;\n", "utf8");

		await expect(
			buildApp({
				entry,
				binaryName: "crust-app",
				outDir: join(dir, "dist"),
				projectDir: dir,
				// Declared and absent: the validator would have found it at config time.
				sidecars: ["bin/vanished.sh"],
				verbose: false,
				app: {
					id: "dev.crust.cleanup",
					name: "Cleanup",
					version: "0.1.0",
					minimumSystemVersion: "13.0",
				},
			}),
		).rejects.toThrow("bin/vanished.sh");

		const dist = join(dir, "dist");
		expect(await stat(join(dist, "Cleanup.app")).catch(() => undefined)).toBeUndefined();
		expect(await stat(join(dist, "crust-app")).catch(() => undefined)).toBeUndefined();
		const names = await readdir(dist).catch(() => [] as string[]);
		expect(names.filter((name) => name.startsWith(".crust-app-build-"))).toEqual([]);
		// Off darwin the flat binary *is* the artefact: a failed sidecar copy must remove it too.
		if (process.platform !== "darwin") {
			expect(names).not.toContain("crust-app");
		}
	}, 120_000);
});
