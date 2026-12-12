/**
 * The unit loader's two routes: a prebuilt library that exports the unit's table is
 * dlopened and never compiled, and with no library at all the TinyCC compile still runs.
 * The prebuilt cases need clang to build a probe library and are skipped without it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { FFIType } from "bun:ffi";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadUnit, nativeUnit, unitOrigins } from "./native-unit.ts";
import { resetShimAudit } from "./shim-audit.ts";
import { shimName, type ShimEnv } from "./shim-loader.ts";

const clang = Bun.spawnSync(["clang", "--version"], { stdout: "ignore", stderr: "ignore" });
const darwin = process.platform === "darwin";

// One process runs every test file, so another file that asked for the instrumented shim leaves
// `requested` set and makes `loadUnit` compile instead of dlopening. These cases are about the
// prebuilt route, so the off state is stated here rather than inherited from file order.
const savedAudit = process.env.CRUST_SHIM_AUDIT;
function auditOff(): void {
	resetShimAudit();
	delete process.env.CRUST_SHIM_AUDIT;
}
function restoreAudit(): void {
	resetShimAudit();
	if (savedAudit === undefined) delete process.env.CRUST_SHIM_AUDIT;
	else process.env.CRUST_SHIM_AUDIT = savedAudit;
}

interface Probe {
	symbols: { shim_probe: () => number };
}

function env(root: string): ShimEnv {
	return {
		execPath: "/nowhere/probe",
		platform: process.platform,
		arch: process.arch,
		cwd: "/nowhere",
		packageRoot: root,
	};
}

/** A real shared library exporting `source`, at its contract name under root/dist/native. */
function plantedLibrary(root: string, source: string): void {
	const file = join(root, "probe.c");
	writeFileSync(file, source);
	const out = join(root, "probe.dylib");
	const flags = darwin ? ["-dynamiclib"] : ["-shared", "-fPIC"];
	const built = Bun.spawnSync(["clang", ...flags, "-o", out, file], {
		stdout: "ignore",
		stderr: "pipe",
	});
	expect(built.exitCode).toBe(0);
	const native = join(root, "dist", "native");
	mkdirSync(native, { recursive: true });
	copyFileSync(out, join(native, shimName(process.platform, process.arch)));
}

function probeUnit(source: string) {
	return nativeUnit({
		name: "probe",
		source,
		flags: [],
		symbols: { shim_probe: { args: [], returns: FFIType.i32 } },
	});
}

describe("native unit loader", () => {
	beforeEach(auditOff);
	afterEach(restoreAudit);
	test.skipIf(clang.exitCode !== 0)("a prebuilt library is dlopened, never compiled", () => {
		const root = mkdtempSync(join(tmpdir(), "crust-unit-"));
		try {
			plantedLibrary(root, "int shim_probe(void) { return 42; }\n");
			// The source is not C: reaching the fallback would fail loudly.
			const unit = loadUnit<Probe>(probeUnit("not C at all"), {
				env: env(root),
				exists: existsSync,
			});
			expect(unit.symbols.shim_probe()).toBe(42);
			expect(unitOrigins().probe?.kind).toBe("framework");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test.skipIf(clang.exitCode !== 0)(
		"a prebuilt missing a unit falls back to TinyCC, not a crash",
		() => {
			const root = mkdtempSync(join(tmpdir(), "crust-unit-"));
			const said: string[] = [];
			const original = console.error;
			console.error = (...parts: unknown[]) => said.push(parts.join(" "));
			try {
				plantedLibrary(root, "int unrelated(void) { return 1; }\n");
				const unit = loadUnit<Probe>(probeUnit("int shim_probe(void) { return 7; }\n"), {
					env: env(root),
					exists: existsSync,
				});
				expect(unit.symbols.shim_probe()).toBe(7);
				expect(unitOrigins().probe?.kind).toBe("compiled");
				expect(said.join("\n")).toContain("compiling it with TinyCC");
			} finally {
				console.error = original;
				rmSync(root, { recursive: true, force: true });
			}
		},
	);

	test("no prebuilt anywhere still compiles with TinyCC", () => {
		const unit = loadUnit<Probe>(probeUnit("int shim_probe(void) { return 7; }\n"), {
			exists: () => false,
		});
		expect(unit.symbols.shim_probe()).toBe(7);
		expect(unitOrigins().probe?.kind).toBe("compiled");
		expect(unitOrigins().probe?.durationMs).toBeGreaterThanOrEqual(0);
	});
});
