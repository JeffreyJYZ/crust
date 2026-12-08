/**
 * The prebuilt darwin shim every budget arm must load, built once before measuring
 * so TinyCC's compile is never charged to crust. Split from the budget's main file
 * to stay under the line cap; the refusal text is here because this is where the
 * decision is made.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { shimName } from "../../src/platform/darwin/shim-loader.ts";
import { tail } from "./startup-budget-launch.ts";

/** The prebuilt shim a shipped darwin launch dlopens from this checkout. */
export function prebuiltShimPath(
	root: string,
	platform = process.platform,
	arch = process.arch,
): string {
	return join(root, "dist", "native", shimName(platform, arch));
}

/**
 * Make the arms measure a shipped launch: build the shim once when dist/native is
 * absent, before any arm runs. Building rather than refusing because a checkout is
 * the one place that can compile, and a manual step before every run is what gets
 * forgotten, silently charging TinyCC's ~21.5 ms to crust again.
 */
export async function ensurePrebuiltShim(root: string): Promise<{ path: string; built: boolean }> {
	const path = prebuiltShimPath(root);
	if (existsSync(path)) return { path, built: false };
	const child = Bun.spawn({
		cmd: [process.execPath, "run", "build:native"],
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	if (code !== 0)
		throw new Error(`bun run build:native exited ${code}: ${tail(stderr || stdout)}`);
	if (!existsSync(path)) {
		throw new Error(
			`dist/native has no ${shimName(process.platform, process.arch)} after the build: ` +
				"the run would measure TinyCC, not a shipped launch",
		);
	}
	return { path, built: true };
}
