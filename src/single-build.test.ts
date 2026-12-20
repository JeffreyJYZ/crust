/**
 * The bundle step's environment pin. Bun 1.5 defaults `Bun.build` to the production bundle, with
 * `process.env.NODE_ENV` inlined as `"production"`, which would ship `crust dev`'s single-file
 * React as the production build and lose its dev messages. `buildPage` passes `development`
 * through, and this proves the inlined NODE_ENV follows the mode on both paths. React's own
 * dev/prod switch reads the same inlined literal, so no React install is needed to prove it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPage } from "./single-build.ts";
import type { SingleApp } from "./single-detect.ts";

const dirs: string[] = [];

/** A plain module with no default export, so the React mount path stays out of the test. */
async function singleApp(): Promise<SingleApp> {
	const dir = await mkdtemp(join(tmpdir(), "crust-single-build-"));
	dirs.push(dir);
	const file = join(dir, "app.ts");
	await writeFile(file, "export const env = process.env.NODE_ENV;\n", "utf8");
	return {
		file,
		dir,
		name: "app",
		config: { app: { id: "crust.single.test", name: "app", version: "0.0.0" }, windows: [] },
	};
}

afterEach(async () => {
	for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** The NODE_ENV literal the bundle inlined, which is the switch React's dev build reads. */
async function bundledEnv(app: SingleApp, dev: boolean): Promise<string | undefined> {
	const build = await buildPage(app, { dev });
	const page = await Bun.file(join(build.dir, "page.js")).text();
	return /env = "(\w+)"/.exec(page)?.[1];
}

describe("buildPage's bundle environment", () => {
	test("dev bundles the development build", async () => {
		expect(await bundledEnv(await singleApp(), true)).toBe("development");
	});

	test("a build bundles the production build", async () => {
		expect(await bundledEnv(await singleApp(), false)).toBe("production");
	});
});
