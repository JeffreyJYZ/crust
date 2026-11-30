/** The scratch project: one symlinked framework, one window, the driver and its backend. */
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { APP_NAME, BINARY_NAME } from "./constants.ts";
import { CONFIG_SOURCE, MAIN_SOURCE } from "./fixture/config.ts";
import { PAGE_SOURCE } from "./fixture/page.ts";

export const REPO_ROOT = resolve(import.meta.dir, "../..");
export const CLI = join(REPO_ROOT, "src/cli/index.ts");

/** The example imports `crust`; a scratch copy has no install, so one symlink stands in. */
const FALLBACK_DEPENDENCY = REPO_ROOT;

export function binaryPath(scratch: string): string {
	return join(scratch, "dist", "Occlusion crust.app", "Contents", "MacOS", BINARY_NAME);
}

export async function sandbox(scratch: string): Promise<string> {
	await mkdir(join(scratch, "node_modules"), { recursive: true });
	await symlink(FALLBACK_DEPENDENCY, join(scratch, "node_modules", "crust"), "dir");
	await mkdir(join(scratch, "public"), { recursive: true });
	await writeFile(join(scratch, "crust.config.ts"), CONFIG_SOURCE, "utf8");
	await writeFile(join(scratch, "main.ts"), MAIN_SOURCE, "utf8");
	await writeFile(
		join(scratch, "public", "index.html"),
		`<!doctype html><html><head><title>${APP_NAME}</title></head>` +
			`<body><script src="/app.js"></script></body></html>`,
	);
	await writeFile(join(scratch, "public", "app.js"), PAGE_SOURCE, "utf8");
	return binaryPath(scratch);
}
