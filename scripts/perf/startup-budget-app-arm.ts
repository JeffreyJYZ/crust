/**
 * The shipped app arm's binary and its one pre-sampling build, split from
 * `startup-budget-arms.ts` so that file stays under the line cap. The build is
 * preflight, so its seconds never land inside the arm's number.
 */
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { shimName } from "../../src/platform/darwin/shim-loader.ts";
import { fixtureApp } from "./fixtures/startup-app/fixture.ts";
import { launch, tail } from "./startup-budget-launch.ts";

const root = resolve(import.meta.dir, "../..");

/** The startup-app fixture directory both the build here and the arm's cwd name. */
export const appFixtureDir = join(root, "scripts/perf/fixtures/startup-app");

/** The CLI entry the repo's own build path runs: `bun src/cli/index.ts build`. */
const CLI = "src/cli/index.ts";
/** A cold compile (`bun compile --trim`, what `crust build` runs) takes seconds, so the build
 * gets its own budget, never a sample's. */
const BUILD_TIMEOUT_MS = 180_000;

/**
 * The compiled binary the app arm launches: the artefact a user starts, never the
 * dev-mode TypeScript entry. Derived from the fixture's own config so a rename cannot
 * leave a stale path behind.
 */
export const APP_BINARY = join(
	appFixtureDir,
	"dist",
	`${fixtureApp.app.name}.app`,
	"Contents/MacOS/crust-app",
);

/**
 * Build the app fixture with the repo's own build path once before sampling: preflight, so
 * its seconds never land inside the arm's number.
 * The prebuilt shim is copied in for the build only, so the bundle carries the same library
 * the platform arm loads, not a stale cache entry, and is removed after for a fresh dev tree.
 * A refusal here is a named error, never a quiet return to the dev entry. Returns build output.
 */
export async function buildAppArm(prebuiltShim?: string): Promise<string> {
	const override =
		prebuiltShim === undefined
			? undefined
			: join(appFixtureDir, "dist", "native", shimName(process.platform, process.arch));
	try {
		if (override !== undefined && prebuiltShim !== undefined) {
			mkdirSync(dirname(override), { recursive: true });
			copyFileSync(prebuiltShim, override);
		}
		const run = await launch([process.execPath, CLI, "build", "--dir", appFixtureDir], {
			timeoutMs: BUILD_TIMEOUT_MS,
		});
		if (run.code !== 0) {
			throw new Error(`crust build exited ${run.code}: ${tail(run.stderr || run.stdout)}`);
		}
		if (!existsSync(APP_BINARY)) {
			throw new Error(`crust build reported success but wrote no binary at ${APP_BINARY}`);
		}
		return `${run.stdout}\n${run.stderr}`;
	} finally {
		if (override !== undefined) rmSync(override, { force: true });
	}
}
