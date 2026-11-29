import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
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
	expect(compileCommand(windows, "cl", "shim.c", "shim.dll", "shim.def")).toContain(
		"/DEF:shim.def",
	);
	expect(compileCommand(darwin, "clang", "shim.c", "shim.dylib")).toContain("-o");
});

test("a missing compiler names the install step", () => {
	const cross = planFor("bun-linux-arm64", "linux", "x64");
	expect(() => locateCompiler(cross, () => null)).toThrow("gcc-aarch64-linux-gnu");
	const darwin = planFor("bun-darwin-arm64", "darwin", "arm64");
	expect(() => locateCompiler(darwin, () => null)).toThrow("xcode-select --install");
	expect(locateCompiler(darwin, () => "/usr/bin/clang")).toBe("/usr/bin/clang");
});

test("expected symbols come from the runtime declarations", () => {
	const darwin = expectedSymbols("darwin");
	expect(darwin.length).toBeGreaterThan(60);
	expect(darwin).toContain("shim_pump");
	expect(darwin).toContain("shim_audit_balance");
	expect(expectedSymbols("linux")).toContain("shim_lib_open");
	const windows = expectedSymbols("windows");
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
