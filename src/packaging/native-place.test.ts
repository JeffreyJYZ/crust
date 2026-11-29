/**
 * Placement is the seam that makes a flat build's loader find the resolved shim:
 * Linux and Windows look beside the executable, never in a checkout's dist/native.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shimLibraryName } from "./native.ts";
import { resolveAndPlaceNative } from "./native-place.ts";
import { BYTES } from "./native-test-fixture.ts";

const NAME = shimLibraryName("linux", "arm64")!;

describe("resolveAndPlaceNative", () => {
	test("a flat build puts the shim beside the executable", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-native-place-"));
		const projectDir = join(dir, "project");
		const outDir = join(projectDir, "dist");
		mkdirSync(outDir, { recursive: true });
		writeFileSync(join(projectDir, "package.json"), "{}");
		const binary = join(outDir, "crust-app");
		writeFileSync(binary, "binary");
		// A dist/native override is the offline route; no fetcher, no cache needed.
		mkdirSync(join(outDir, "native"), { recursive: true });
		writeFileSync(join(outDir, "native", NAME), BYTES);
		try {
			const result = await resolveAndPlaceNative({
				projectDir,
				outDir,
				platform: "linux",
				arch: "arm64",
				binary,
				bundles: false,
				app: {
					id: "land.jyz.test",
					name: "Test",
					version: "0.1.0",
					minimumSystemVersion: "13.0",
				},
			});
			const target = join(outDir, shimLibraryName("linux", "arm64")!);
			expect(new Uint8Array(readFileSync(target))).toEqual(BYTES);
			expect(statSync(target).mode & 0o111).not.toBe(0);
			expect(result.summary).toBe("native: dist/native (developer override)");
			expect(result.assembled).toBeUndefined();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
