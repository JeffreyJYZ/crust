/**
 * The darwin half of the native build. One library carries the main shim and every C
 * unit the launch path loads, so nine `cc()` call sites become one `dlopen` path.
 *
 * Each unit is its own translation unit, because a unit's statics are private to it and
 * merging the text would share them. The audit prelude exports four counters from every
 * audited unit, so each unit's copies are renamed; the main unit keeps the real names and
 * is the only one whose counters a symbol table binds.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NATIVE_UNITS } from "../../src/platform/darwin/native-units.ts";
import { auditSymbols } from "../../src/platform/darwin/shim-audit.ts";
import type { BuildPlan } from "./plan.ts";

export interface DarwinSources {
	main: string;
	units: Array<{ name: string; file: string }>;
}

/** Rename one unit's audit exports before its prelude defines them. */
export function auditRenames(name: string): string {
	// A unit name is a report label (`status-bar`) and a C identifier cannot carry a hyphen.
	const id = name.replace(/[^A-Za-z0-9_]/g, "_");
	const lines = Object.keys(auditSymbols).map(
		(symbol) => `#define ${symbol} crust_${id}_${symbol}`,
	);
	return `${lines.join("\n")}\n`;
}

/** Write the main source and one file per unit, each ready to compile. */
export async function writeDarwinSources(
	dir: string,
	target: string,
	mainSource: string,
): Promise<DarwinSources> {
	const main = join(dir, `${target}.main.c`);
	await writeFile(main, mainSource, "utf8");
	const units: DarwinSources["units"] = [];
	for (const unit of NATIVE_UNITS) {
		const file = join(dir, `${target}.${unit.name}.c`);
		await writeFile(file, `${auditRenames(unit.name)}${unit.source}`, "utf8");
		units.push({ name: unit.name, file });
	}
	return { main, units };
}

/** Every `-framework` pair once, across the main plan and the unit flags. */
export function frameworkFlags(flagLists: string[][]): string[] {
	const names: string[] = [];
	for (const flags of flagLists) {
		for (let index = 0; index < flags.length - 1; index++) {
			const name = flags[index + 1];
			if (flags[index] === "-framework" && name !== undefined && !names.includes(name))
				names.push(name);
		}
	}
	return names.flatMap((name) => ["-framework", name]);
}

/** The exact command printed in CI logs: one link over every source. */
export function darwinCommand(
	plan: BuildPlan,
	compiler: string,
	out: string,
	sources: DarwinSources,
): string[] {
	const frameworks = frameworkFlags([plan.flags, ...NATIVE_UNITS.map((unit) => unit.flags)]);
	// The plan's own flags carry the main shim's frameworks; the union adds any a unit needs.
	const base = plan.flags.filter((flag, index) => {
		const previous = plan.flags[index - 1];
		return flag !== "-framework" && previous !== "-framework";
	});
	return [
		compiler,
		...base,
		...frameworks,
		"-o",
		out,
		sources.main,
		...sources.units.map((unit) => unit.file),
	];
}

/** Every symbol a unit binds, so the build proves the library exports all of them. */
export function unitSymbolNames(): string[] {
	return NATIVE_UNITS.flatMap((unit) => Object.keys(unit.symbols));
}
