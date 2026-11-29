/**
 * Names and bundle paths for the prebuilt shim, shared by packaging, the CI build
 * step and the platform loader. One home matters: a dylib built under one name and
 * looked up under another is a silent fallback to TinyCC, which is exactly the
 * class of failure `verify:package` exists to catch.
 */

import { readdir } from "node:fs/promises";
import { join } from "node:path";

/** Contract names, keyed by the Bun `process.platform` / `process.arch` pair. */
export function shimLibraryName(
	platform: NodeJS.Platform = process.platform,
	arch: string = process.arch,
): string | undefined {
	if (arch !== "arm64" && arch !== "x64") return undefined;
	if (platform === "darwin") return `libcrust-shim-darwin-${arch}.dylib`;
	if (platform === "linux") return `libcrust-shim-linux-${arch}.so`;
	if (platform === "win32") return `crust-shim-windows-${arch}.dll`;
	return undefined;
}

/** Only contract-shaped names are signed and bundled; other Frameworks are the app's. */
const SHIM_NAME =
	/^(libcrust-shim-darwin-(?:arm64|x64)\.dylib|libcrust-shim-linux-(?:arm64|x64)\.so|crust-shim-windows-(?:arm64|x64)\.dll)$/;

export function isShimLibraryName(name: string): boolean {
	return SHIM_NAME.test(name);
}

/** macOS puts nested code in `Contents/Frameworks`, never beside the executable. */
export function frameworksDir(appPath: string): string {
	return join(appPath, "Contents", "Frameworks");
}

/** Real dylibs already in a bundle, used to decide signing and the JIT entitlement. */
export async function bundledNativeLibraries(appPath: string): Promise<string[]> {
	const dir = frameworksDir(appPath);
	const names = await readdir(dir).catch(() => [] as string[]);
	return names
		.filter(isShimLibraryName)
		.sort()
		.map((name) => join(dir, name));
}
