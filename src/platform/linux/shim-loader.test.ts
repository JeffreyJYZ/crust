/**
 * The prebuilt-shim lookup, proven with an injected `exists`/`open`/`compile`. No ELF, no GTK and
 * no `dlopen` happen here, so these assertions run on macOS as well as on a Linux runner.
 */
import { describe, expect, test } from "bun:test";
import {
	linuxCompileCommand,
	loadShim,
	shimLibraryName,
	type LinuxShimTable,
	type NativeShimLibrary,
	type ShimLoadDeps,
} from "./shim-loader.ts";

const NAME = "libcrust-shim-linux-arm64.so";
const EXE = "/opt/crust/bin/crust";
const BESIDE = "/opt/crust/bin/libcrust-shim-linux-arm64.so";
const DIST = "dist/native/libcrust-shim-linux-arm64.so";

interface Options {
	exists?: (path: string) => boolean;
	open?: (path: string) => LinuxShimTable;
}

function harness(options: Options = {}) {
	const log = { exists: [] as string[], open: [] as string[], compile: 0, debug: [] as string[] };
	const compiled: NativeShimLibrary = { symbols: { tag: "tcc" } as unknown as LinuxShimTable };
	const opened = new Map<string, NativeShimLibrary>();
	const deps: ShimLoadDeps = {
		execPath: EXE,
		arch: "arm64",
		exists: (path) => {
			log.exists.push(path);
			return options.exists?.(path) ?? false;
		},
		open: (path) => {
			log.open.push(path);
			const library: NativeShimLibrary = {
				symbols: options.open?.(path) ?? ({} as LinuxShimTable),
			};
			opened.set(path, library);
			return library;
		},
		compile: () => {
			log.compile++;
			return compiled;
		},
		debug: (line) => log.debug.push(line),
	};
	return { deps, log, compiled, opened };
}

describe("artefact naming", () => {
	test("uses Bun's arch tokens in the contract's file names", () => {
		expect(shimLibraryName("arm64")).toBe(NAME);
		expect(shimLibraryName("x64")).toBe("libcrust-shim-linux-x64.so");
	});

	test("an unknown architecture has no prebuilt name", () => {
		expect(() => shimLibraryName("riscv64")).toThrow("no prebuilt Linux shim");
	});
});

describe("the external compile command", () => {
	test("is a shared object at -O2 with no linked libraries", () => {
		expect(linuxCompileCommand(NAME, "shim.c")).toEqual([
			"cc",
			"-shared",
			"-fPIC",
			"-O2",
			"-o",
			NAME,
			"shim.c",
		]);
		const args = linuxCompileCommand(NAME, "shim.c");
		expect(args).not.toContain("-l");
		expect(args).not.toContain("-I");
		expect(args.filter((arg) => arg.startsWith("-l") || arg.startsWith("-I"))).toEqual([]);
	});
});

describe("lookup order", () => {
	test("probes beside the executable before dist/native, then compiles", () => {
		const { deps, log, compiled } = harness();
		const result = loadShim(deps);
		expect(log.exists).toEqual([BESIDE, DIST]);
		expect(log.open).toEqual([]);
		expect(log.compile).toBe(1);
		expect(result).toMatchObject({ origin: "tcc" });
		expect(result.symbols).toBe(compiled.symbols);
		expect(result.handle).toBe(compiled);
		expect(log.debug).toHaveLength(1);
	});

	test("loads dist/native when nothing sits beside the executable", () => {
		const { deps, log, opened } = harness({ exists: (path) => path === DIST });
		const result = loadShim(deps);
		expect(log.exists).toEqual([BESIDE, DIST]);
		expect(log.open).toEqual([DIST]);
		expect(log.compile).toBe(0);
		expect(result).toMatchObject({ origin: "dist-native", path: DIST });
		const expected = opened.get(DIST);
		expect(expected).toBeDefined();
		if (!expected) return;
		expect(result.symbols).toBe(expected.symbols);
		expect(result.handle).toBe(expected);
	});

	test("a library beside the executable wins over dist/native", () => {
		const { deps, log, opened } = harness({ exists: () => true });
		const result = loadShim(deps);
		expect(log.open).toEqual([BESIDE]);
		expect(result.origin).toBe("beside-executable");
		expect(result.handle).toBe(opened.get(BESIDE));
		expect(log.compile).toBe(0);
	});

	test("keeps a symbol table that is not an enumerable own key of the library", () => {
		// bun:ffi's library exposes `symbols` off-object; spreading that library produced an
		// undefined table and every GTK command answered `symbols.shim_* is not an object`.
		const table = { shim_lib_open: () => 1 } as unknown as LinuxShimTable;
		const library: NativeShimLibrary = Object.defineProperty({}, "symbols", {
			value: table,
			enumerable: false,
		}) as NativeShimLibrary;
		const deps: ShimLoadDeps = {
			execPath: EXE,
			arch: "arm64",
			exists: () => true,
			open: () => library,
			compile: () => {
				throw new Error("compile must not run");
			},
		};
		expect(loadShim(deps).symbols).toBe(table);
	});
});

describe("a present library that will not load", () => {
	test("names the beside-executable path and never compiles", () => {
		const { deps, log } = harness({
			exists: () => true,
			open: (path) => {
				if (path === BESIDE) throw new Error("wrong ELF class");
				return {} as LinuxShimTable;
			},
		});
		let message = "";
		try {
			loadShim(deps);
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
		}
		expect(message).toContain(BESIDE);
		expect(message).toContain("wrong ELF class");
		expect(log.open).toEqual([BESIDE]);
		expect(log.compile).toBe(0);
	});

	test("names the artefact path and the missing runtime library in one error", () => {
		const { deps, log } = harness({
			exists: (path) => path === DIST,
			open: () => {
				throw new Error("libgtk-3.so.0: cannot open shared object file");
			},
		});
		let message = "";
		try {
			loadShim(deps);
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
		}
		// Same vocabulary as the smoke and the e2e check: a Linux user must be told the soname.
		expect(message).toContain(DIST);
		expect(message).toContain("libgtk-3.so.0");
		expect(log.compile).toBe(0);
	});
});
