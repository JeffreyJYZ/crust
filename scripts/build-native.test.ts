import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { windowsShimSymbols } from "../src/platform/windows/ffi.ts";
import { NATIVE_UNITS } from "../src/platform/darwin/native-units.ts";
import { auditRenames, darwinCommand, unitSymbolNames } from "./build-native/darwin.ts";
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

test("the darwin library links the main shim and every launch unit in one command", () => {
	const plan = planFor("bun-darwin-arm64", "darwin", "arm64");
	const sources = {
		main: "/b/main.c",
		units: NATIVE_UNITS.map((unit) => ({ name: unit.name, file: `/b/${unit.name}.c` })),
	};
	const command = darwinCommand(plan, "clang", "/o/lib.dylib", sources);
	expect(command).toContain("/b/main.c");
	for (const unit of sources.units) expect(command).toContain(unit.file);
	// The union is deduplicated: AppKit is linked once however many units declare it.
	expect(command.filter((flag) => flag === "AppKit").length).toBe(1);
	expect(command.filter((flag) => flag === "-framework").length).toBeGreaterThanOrEqual(4);
	expect(unitSymbolNames().length).toBeGreaterThan(60);
});

test("each unit's audit exports are renamed to a unique C identifier", () => {
	const names = NATIVE_UNITS.map((unit) => auditRenames(unit.name));
	expect(new Set(names).size).toBe(names.length);
	for (const text of names) {
		expect(text).toMatch(
			/^#define shim_audit_balance crust_[A-Za-z0-9_]+_shim_audit_balance$/m,
		);
	}
	// A report label may carry a hyphen; a C identifier may not.
	expect(auditRenames("status-bar")).toContain("crust_status_bar_shim_audit_balance");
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

// The proof compiles a real library with clang. Bun's default per-test and per-hook budget is
// 5 s; on a loaded runner clang had not finished and the harness killed the child mid-compile.
// Give both the hook that compiles and the test that resolves symbols the same explicit budget.
const COMPILE_BUDGET_MS = 60_000;
let fixtureDir: string | undefined;
let fixtureLib: string | undefined;
let fixtureChild: Bun.Subprocess | undefined;

beforeAll(async () => {
	const compiler = Bun.which("clang") ?? Bun.which("cc");
	if (compiler === null || compiler === undefined)
		throw new Error("no C compiler on PATH (clang or cc); the dlopen proof needs one");
	fixtureDir = await mkdtemp(join(tmpdir(), "crust-build-native-"));
	try {
		const source = join(fixtureDir, "tiny.c");
		await writeFile(
			source,
			"int shim_probe_a(void) { return 1; }\nint shim_probe_b(void) { return 2; }\n",
		);
		const platform = process.platform as Platform;
		fixtureLib = join(fixtureDir, platform === "darwin" ? "libtiny.dylib" : "libtiny.so");
		const argv =
			platform === "darwin"
				? [compiler, "-dynamiclib", "-O2", "-o", fixtureLib, source]
				: [compiler, "-shared", "-fPIC", "-O2", "-o", fixtureLib, source];
		const child = Bun.spawn(argv, { stdout: "pipe", stderr: "pipe" });
		fixtureChild = child;
		// Own the deadline as well as the hook's: a hung compiler must have its child killed
		// here, not merely reported by Bun's dangling-process sweep after the test is gone.
		const watchdog = setTimeout(() => child.kill(), COMPILE_BUDGET_MS);
		try {
			const [stdout, stderr, exitCode] = await Promise.all([
				new Response(child.stdout).text(),
				new Response(child.stderr).text(),
				child.exited,
			]);
			if (exitCode !== 0)
				throw new Error(`${compiler} exited ${exitCode}\n${stdout}${stderr}`.trim());
		} finally {
			clearTimeout(watchdog);
			child.kill();
			fixtureChild = undefined;
		}
	} catch (error) {
		await rm(fixtureDir, { recursive: true, force: true });
		fixtureDir = undefined;
		fixtureLib = undefined;
		throw error;
	}
}, COMPILE_BUDGET_MS);

afterAll(async () => {
	fixtureChild?.kill();
	fixtureChild = undefined;
	if (fixtureDir !== undefined) await rm(fixtureDir, { recursive: true, force: true });
});

test(
	"dlopen resolves every named symbol, and names the ones it cannot",
	async () => {
		if (fixtureLib === undefined) throw new Error("fixture library was not built");
		const platform = process.platform as Platform;
		const good = verifySymbols(fixtureLib, platform, ["shim_probe_a", "shim_probe_b"]);
		expect(good.missing).toEqual([]);
		expect(good.method).toBe("dlopen");
		const bad = verifySymbols(fixtureLib, platform, ["shim_probe_a", "shim_absent_for_test"]);
		expect(bad.missing).toEqual(["shim_absent_for_test"]);
	},
	COMPILE_BUDGET_MS,
);
