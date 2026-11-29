import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { windowsShimSymbols } from "../src/platform/windows/ffi.ts";
import { peExportNames } from "./build-native/pe-exports.ts";
import {
	ARTEFACTS,
	artefactName,
	compileCommand,
	locateCompiler,
	planFor,
	type Platform,
} from "./build-native/plan.ts";
import { expectedSymbols, verifySymbols } from "./build-native/verify.ts";

test("contract artefact names, and no invented architecture", () => {
	expect(ARTEFACTS["bun-darwin-arm64"]).toBe("libcrust-shim-darwin-arm64.dylib");
	expect(ARTEFACTS["bun-darwin-x64"]).toBe("libcrust-shim-darwin-x64.dylib");
	expect(ARTEFACTS["bun-linux-arm64"]).toBe("libcrust-shim-linux-arm64.so");
	expect(ARTEFACTS["bun-linux-x64"]).toBe("libcrust-shim-linux-x64.so");
	expect(ARTEFACTS["bun-windows-arm64"]).toBe("crust-shim-windows-arm64.dll");
	expect(ARTEFACTS["bun-windows-x64"]).toBe("crust-shim-windows-x64.dll");
	expect(artefactName("darwin", "arm64")).toBe(ARTEFACTS["bun-darwin-arm64"]);
	expect(() => artefactName("darwin", "ia32")).toThrow("no prebuilt shim");
});

test("one compile command per platform, with the cross boundary named", () => {
	const darwin = planFor("bun-darwin-x64", "darwin", "arm64");
	expect(darwin.cross).toBe(true);
	expect(darwin.flags).toContain("WebKit");
	expect(darwin.flags).toContain("x86_64");
	expect(darwin.name).toMatch(/\.dylib$/);

	const linux = planFor("bun-linux-arm64", "linux", "x64");
	expect(linux.compiler).toBe("aarch64-linux-gnu-gcc");
	expect(linux.cross).toBe(true);
	expect(linux.flags).toEqual(["-shared", "-fPIC", "-O2"]);
	expect(linux.name).toMatch(/\.so$/);

	const windows = planFor("bun-windows-x64", "win32", "x64");
	expect(windows.def).toBe(true);
	expect(windows.name).toMatch(/\.dll$/);
	// /DEF is a LINK option, not a CL option: CL only forwards it after /link, and /link must
	// follow the source so LINK receives the whole remainder of the command line.
	const winArgs = compileCommand(windows, "cl", "shim.c", "shim.dll", "shim.def");
	expect(winArgs).toContain("/link");
	expect(winArgs.at(-1)).toBe("/DEF:shim.def");
	expect(winArgs.indexOf("/link")).toBeGreaterThan(winArgs.indexOf("shim.c"));
	expect(compileCommand(darwin, "clang", "shim.c", "shim.dylib")).toContain("-o");
});

test("a missing compiler says so by name, with the install step", () => {
	const cross = planFor("bun-linux-arm64", "linux", "x64");
	expect(() => locateCompiler(cross, () => null)).toThrow(
		"compiler not found: aarch64-linux-gnu-gcc",
	);
	const darwin = planFor("bun-darwin-arm64", "darwin", "arm64");
	expect(() => locateCompiler(darwin, () => null)).toThrow("compiler not found: clang");
	const windows = planFor("bun-windows-x64", "win32", "x64");
	expect(() => locateCompiler(windows, () => null)).toThrow("compiler not found: cl");
	expect(locateCompiler(darwin, () => "/usr/bin/clang")).toBe("/usr/bin/clang");
});

test("expected symbols come from the runtime declarations", () => {
	const darwin = expectedSymbols("darwin");
	expect(darwin.length).toBeGreaterThan(60);
	expect(darwin).toContain("shim_pump");
	expect(darwin).toContain("shim_audit_balance");
	expect(expectedSymbols("linux")).toContain("shim_lib_open");
	const windows = expectedSymbols("windows");
	expect(windows).toEqual(Object.keys(windowsShimSymbols).sort());
	expect(windows.length).toBeGreaterThan(100);
	expect(windows).toContain("shim_com_init");
});

test("every declared symbol has a C definition in its own shim", async () => {
	for (const platform of ["darwin", "linux", "windows"] as const) {
		const dir = join(import.meta.dir, `../src/platform/${platform}/shim`);
		const files = (await readdir(dir)).filter((file) => file.endsWith(".c"));
		const source = (
			await Promise.all(files.map((file) => Bun.file(join(dir, file)).text()))
		).join("\n");
		const undefinedNames = expectedSymbols(platform).filter(
			(name) => !new RegExp(`\\b${name}\\s*\\(`).test(source),
		);
		expect(undefinedNames).toEqual([]);
	}
});

/**
 * Minimal PE32+ with one section and an export directory listing exactly `names`.
 * `pe` is the 4-byte signature at 0x40, so the COFF header starts at 0x44: Machine there,
 * NumberOfSections at +2, SizeOfOptionalHeader at +16, optional header at pe+24.
 */
function fakePe(names: string[]): Buffer {
	const bytes = Buffer.alloc(0x800);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const w16 = (at: number, value: number): void => view.setUint16(at, value, true);
	const w32 = (at: number, value: number): void => view.setUint32(at, value, true);
	w16(0, 0x5a4d);
	w32(0x3c, 0x40);
	w32(0x40, 0x00004550);
	w16(0x44, 0x8664);
	w16(0x46, 1);
	w16(0x54, 0xf0);
	const optional = 0x58;
	w16(optional, 0x20b);
	w32(optional + 112, 0x1000);
	w32(optional + 116, 40);
	const section = optional + 0xf0;
	w32(section + 8, 0x400);
	w32(section + 12, 0x1000);
	w32(section + 16, 0x400);
	w32(section + 20, 0x400);
	w32(0x400 + 20, names.length); // NumberOfFunctions
	w32(0x400 + 24, names.length); // NumberOfNames
	w32(0x400 + 32, 0x1100); // AddressOfNames
	for (const [index, name] of names.entries()) {
		w32(0x500 + index * 4, 0x1200 + index * 0x40);
		Buffer.from(`${name}\0`).copy(bytes, 0x600 + index * 0x40);
	}
	return bytes;
}

test("a PE export directory, not a silent empty DLL, decides the Windows symbol proof", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-build-native-pe-"));
	try {
		const dll = join(dir, "crust-shim-windows-x64.dll");
		await writeFile(dll, fakePe(["shim_win32_ready", "shim_com_init"]));
		expect(peExportNames(dll)).toEqual(["shim_win32_ready", "shim_com_init"]);
		const proof = verifySymbols(dll, "windows", ["shim_win32_ready", "shim_absent_test"]);
		expect(proof.method).toBe("pe");
		expect(proof.missing).toEqual(["shim_absent_test"]);
		// The success path must also be a PE proof: no dlopen, no missing names, and the
		// caller can print `symbols <n> declared, 0 missing` from this result alone.
		const complete = verifySymbols(dll, "windows", ["shim_win32_ready", "shim_com_init"]);
		expect(complete.method).toBe("pe");
		expect(complete.missing).toEqual([]);
		const empty = join(dir, "no-exports.dll");
		await writeFile(empty, fakePe([]));
		expect(verifySymbols(empty, "windows", ["shim_win32_ready"]).missing).toEqual([
			"shim_win32_ready",
		]);
		const junk = join(dir, "junk.dll");
		await writeFile(junk, "not a PE");
		expect(() => peExportNames(junk)).toThrow("not a PE image");
		expect(() => peExportNames(join(dir, "never-linked.dll"))).toThrow("DLL was not produced");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("dlopen resolves every named symbol, and names the ones it cannot", async () => {
	const compiler = Bun.which("clang") ?? Bun.which("cc");
	if (compiler === null) {
		console.log("SKIP  no host C compiler; symbol-resolution proof needs one");
		return;
	}
	const dir = await mkdtemp(join(tmpdir(), "crust-build-native-"));
	try {
		const source = join(dir, "tiny.c");
		await writeFile(
			source,
			"int shim_probe_a(void) { return 1; }\nint shim_probe_b(void) { return 2; }\n",
		);
		const platform = process.platform as Platform;
		const lib = join(dir, platform === "darwin" ? "libtiny.dylib" : "libtiny.so");
		const argv =
			platform === "darwin"
				? [compiler, "-dynamiclib", "-O2", "-o", lib, source]
				: [compiler, "-shared", "-fPIC", "-O2", "-o", lib, source];
		const built = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe" });
		expect(built.exitCode).toBe(0);

		const good = verifySymbols(lib, platform, ["shim_probe_a", "shim_probe_b"]);
		expect(good.missing).toEqual([]);
		expect(good.method).toBe("dlopen");
		const bad = verifySymbols(lib, platform, ["shim_probe_a", "shim_absent_for_test"]);
		expect(bad.missing).toEqual(["shim_absent_for_test"]);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
