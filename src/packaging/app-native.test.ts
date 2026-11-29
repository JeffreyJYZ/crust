/**
 * A released app carries the signed dylib in `Contents/Frameworks`; a checkout with
 * no built artefact stays byte-for-byte on the TinyCC path. The bundle layout is the
 * contract the loader and codesign both rely on, so it is asserted here, not inferred.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assembleApp } from "./app";
import { shimLibraryName } from "./native";

const base = {
	id: "land.jyz.native",
	name: "Native",
	version: "0.1.0",
	minimumSystemVersion: "13.0",
};

function project(): { dir: string; binary: string; outDir: string; cleanup(): void } {
	const dir = mkdtempSync(join(tmpdir(), "crust-app-native-"));
	const binary = join(dir, "crust-app");
	writeFileSync(binary, "binary");
	const outDir = join(dir, "dist");
	mkdirSync(outDir);
	return { dir, binary, outDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("prebuilt library in the .app", () => {
	test("an artefact in <outDir>/native lands in Contents/Frameworks, executable", async () => {
		const p = project();
		try {
			const name = shimLibraryName("darwin", "arm64");
			if (!name) throw new Error("arm64 dylib name missing");
			mkdirSync(join(p.outDir, "native"), { recursive: true });
			writeFileSync(join(p.outDir, "native", name), "dylib");
			const built = await assembleApp({ ...base, binary: p.binary, outDir: p.outDir });
			const target = join(built.appPath, "Contents", "Frameworks", name);
			expect(built.nativeLibraryPath).toBe(target);
			expect(statSync(target).isFile()).toBe(true);
			expect(statSync(target).mode & 0o111).not.toBe(0);
		} finally {
			p.cleanup();
		}
	});

	test("no artefact keeps the old bundle with no Frameworks directory", async () => {
		const p = project();
		try {
			const built = await assembleApp({ ...base, binary: p.binary, outDir: p.outDir });
			expect(built.nativeLibraryPath).toBeUndefined();
			expect(() => statSync(join(built.appPath, "Contents", "Frameworks"))).toThrow();
		} finally {
			p.cleanup();
		}
	});

	test("an explicitly named artefact that is missing fails loudly", async () => {
		const p = project();
		try {
			const name = shimLibraryName("darwin", "x64");
			if (!name) throw new Error("x64 dylib name missing");
			await expect(
				assembleApp({
					...base,
					binary: p.binary,
					outDir: p.outDir,
					nativeLibrary: join(p.dir, name),
				}),
			).rejects.toThrow("does not exist");
		} finally {
			p.cleanup();
		}
	});
});
