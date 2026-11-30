/** Shared, offline-only fixtures for the build-time shim lookup tests. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shimLibraryName } from "./native.ts";
import type { NativeAsset, NativeFetcher } from "./native-cache.ts";
import { resolveNativeLibrary } from "./native-resolve.ts";

export const NAME = shimLibraryName("darwin", "arm64")!;
export const TAG = "v0.2.26";
export const BYTES = new TextEncoder().encode("a prebuilt dylib");

export function fixture(pin = `github:JeffreyJYZ/crust#${TAG}`) {
	const dir = mkdtempSync(join(tmpdir(), "crust-native-resolve-"));
	const projectDir = join(dir, "project");
	const outDir = join(projectDir, "dist");
	const cacheRoot = join(dir, "cache");
	/** Empty by default: resolution-order tests must not depend on real shim-source mtimes. */
	const shimSourceDir = join(dir, "shim-sources");
	mkdirSync(outDir, { recursive: true });
	mkdirSync(shimSourceDir, { recursive: true });
	writeFileSync(
		join(projectDir, "package.json"),
		JSON.stringify({ devDependencies: { crust: pin } }),
	);
	return {
		dir,
		projectDir,
		outDir,
		cacheRoot,
		shimSourceDir,
		cacheDir: join(dir, "cache", "crust", "native", TAG),
		cleanup: () => rmSync(dir, { recursive: true, force: true }),
		resolve: (fetcher: NativeFetcher, print?: (line: string) => void) =>
			resolveNativeLibrary({
				projectDir,
				outDir,
				cacheRoot,
				shimSourceDir,
				platform: "darwin",
				arch: "arm64",
				version: "0.2.25",
				fetcher,
				...(print ? { print } : {}),
			}),
	};
}

export const asset = (size = BYTES.byteLength, digest?: string): NativeAsset => ({
	name: NAME,
	size,
	...(digest ? { digest } : {}),
	bytes: BYTES,
});
