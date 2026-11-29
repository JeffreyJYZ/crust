/**
 * Probe: does the product's TinyCC shim compile cost runtime performance versus
 * clang -O2? Four builds of the SAME audited source: cc() (product), clang -O2,
 * clang -O0 (optimization control) and a second clang -O2 (noise control). All
 * load in one process through bun:ffi, so only generated code can differ.
 * No GUI: the pump gets a CFRunLoop mode, no window, no app activation.
 * p95 is per 1000-call batch; load average is sampled before every measurement.
 * Run: bun scripts/probe-shim-codegen.ts
 */
import { mkdtempSync, rmSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { cc, dlopen, ptr } from "bun:ffi";
import { materialiseNativeSource } from "../src/native-source.ts";
import { auditSource } from "../src/platform/darwin/shim-audit.ts";
import { shimSource } from "../src/platform/darwin/shim-source.ts";
import {
	BATCH,
	clang,
	ITERATIONS,
	measure,
	PUMP_CALLS,
	ROUNDS,
	SPEC,
	summarise,
	TICK_NS,
	type Build,
	type Closable,
	type Killer,
	type Symbols,
} from "./probe-shim-codegen-lib.ts";

const temp = mkdtempSync(join(tmpdir(), "crust-shim-codegen-"));
const children: Killer[] = [];
const libs: Closable[] = [];

async function main(): Promise<void> {
	const source = materialiseNativeSource("crust-shim-probe", auditSource(shimSource), temp);
	const o2 = join(temp, "shim-O2.dylib");
	const o2b = join(temp, "shim-O2b.dylib");
	const o0 = join(temp, "shim-O0.dylib");
	await Promise.all([
		clang("-O2", source, o2, children),
		clang("-O2", source, o2b, children),
		clang("-O0", source, o0, children),
	]);

	const tcc = cc({
		source,
		flags: [
			"-framework",
			"AppKit",
			"-framework",
			"Foundation",
			"-framework",
			"WebKit",
			"-framework",
			"CoreFoundation",
		],
		symbols: SPEC,
	});
	libs.push(tcc);
	const built: Build[] = [{ name: "tcc-cc()", symbols: tcc.symbols as Symbols, lib: tcc }];
	for (const [name, path] of [
		["clang-O2", o2],
		["clang-O0", o0],
		["clang-O2-b", o2b],
	] as const) {
		const lib = dlopen(path, SPEC);
		libs.push(lib);
		built.push({ name, symbols: lib.symbols as Symbols, lib });
	}

	const cls = ptr(new TextEncoder().encode("NSString\0"));
	const sel = ptr(new TextEncoder().encode("description\0"));
	const bytes = ptr(new TextEncoder().encode("crust-shim-codegen\0"));
	for (const build of built) {
		const s = build.symbols;
		const ok = [
			Number(s.shim_cls(cls)) !== 0,
			Number(s.shim_sel(sel)) !== 0,
			Number(s.shim_cstr_len(bytes)) === 18,
			Number(s.shim_mode()) !== 0,
		];
		if (ok.includes(false)) throw new Error(`${build.name}: symbol sanity failed ${ok}`);
	}

	const cases = [
		{
			label: "shim_cls",
			calls: ITERATIONS,
			batch: BATCH,
			fn: (s: Symbols) => () => s.shim_cls(cls),
		},
		{
			label: "shim_cstr_len",
			calls: ITERATIONS,
			batch: BATCH,
			fn: (s: Symbols) => () => s.shim_cstr_len(bytes),
		},
		{
			label: "shim_pump",
			calls: PUMP_CALLS,
			batch: PUMP_CALLS,
			fn: (s: Symbols) => {
				const mode = s.shim_mode();
				return () => s.shim_pump(mode);
			},
		},
	];

	const results = new Map<string, Map<string, Float64Array[]>>();
	const loads: number[] = [];
	for (const c of cases) {
		const perBuild = new Map(built.map((b) => [b.name, [] as Float64Array[]]));
		for (let round = 0; round < ROUNDS; round++) {
			for (const build of round % 2 === 0 ? built : [...built].reverse()) {
				loads.push(loadavg()[0] ?? 0);
				perBuild.get(build.name)!.push(measure(c.fn(build.symbols), c.calls, c.batch));
			}
		}
		results.set(c.label, perBuild);
	}

	const o2Median = (label: string) => summarise(results.get(label)!.get("clang-O2")!).median;
	const fmt = (n: number) => n.toFixed(n < 1_000 ? 1 : 0);
	console.log("\nbuild         symbol          median ns     p95 ns    vs -O2");
	console.log("------------------------------------------------------------");
	for (const c of cases) {
		const base = o2Median(c.label);
		for (const build of built) {
			const r = summarise(results.get(c.label)!.get(build.name)!);
			console.log(
				`${build.name.padEnd(13)} ${c.label.padEnd(15)} ${fmt(r.median).padStart(9)} ${fmt(r.p95).padStart(10)} ${(r.median / base).toFixed(2).padStart(8)}x`,
			);
		}
	}
	const gap = (name: string, label = "shim_cls") =>
		summarise(results.get(label)!.get(name)!).median - o2Median(label);
	console.log(
		`\nloadavg 1m: min ${Math.min(...loads).toFixed(2)} max ${Math.max(...loads).toFixed(2)} (${loads.length} samples)`,
	);
	console.log(`${Math.max(...loads) > 2 ? "CONTAMINATED" : "load <= 2.0"}`);
	for (const label of ["shim_cls", "shim_cstr_len", "shim_pump"]) {
		const delta = gap("tcc-cc()", label);
		console.log(
			`${label}: tcc-O2 ${delta.toFixed(1)} ns, O0-O2 ${gap("clang-O0", label).toFixed(1)} ns, O2b-O2 ${gap("clang-O2-b", label).toFixed(1)} ns, calls/tick to matter ${delta > 0 ? Math.round(TICK_NS / delta).toLocaleString() : "n/a"}`,
		);
	}
}

try {
	await main();
} finally {
	for (const child of children) {
		try {
			child.kill();
		} catch {
			// already exited
		}
	}
	for (const lib of libs) lib.close();
	rmSync(temp, { recursive: true, force: true });
}
