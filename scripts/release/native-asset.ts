#!/usr/bin/env bun
/**
 * Pick the one prebuilt shim a release target owns. Contract name only: MSVC writes .exp and
 * .lib beside its DLL, and a future toolchain will invent another suffix. A directory scan
 * that counts files, or a glob that accepts anything named `crust-shim-*`, breaks on each one.
 *
 *   bun scripts/release/native-asset.ts --dir dist/native --target bun-windows-x64
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { cac } from "cac";
import { isShimLibraryName } from "../../src/packaging/native.ts";
import { ARTEFACTS } from "../build-native/plan.ts";
import type { Target } from "./targets.ts";

export interface Selection {
	/** Absolute-or-relative path of the one contract-named shim, when there is one. */
	path?: string;
	/** Windows may ship none: its loader compiles the DLL at launch. */
	skipped?: boolean;
}

/**
 * Strict in both directions: one shim, of the exact contract name for this target. Zero is a
 * documented fallback on Windows only; two is a build bug, never a tie to break by sort order.
 */
export async function selectNativeAsset(dir: string, target: Target): Promise<Selection> {
	const expected = ARTEFACTS[target];
	const names = (await readdir(dir).catch(() => [] as string[])).filter(isShimLibraryName).sort();
	if (names.length > 1)
		throw new Error(
			`expected at most one shim in ${dir}/, found ${names.length}: ${names.join(", ")}`,
		);
	if (names.length === 0) {
		if (target.startsWith("bun-windows-")) return { skipped: true };
		throw new Error(`expected a shim in ${dir}/ for ${target}`);
	}
	if (names[0] !== expected)
		throw new Error(`${dir}/${names[0]} is not ${target}'s contract name ${expected}`);
	return { path: join(dir, names[0] ?? "") };
}

async function main(): Promise<void> {
	const cli = cac("native-asset");
	cli.option("--dir <dir>", "directory holding built shims");
	cli.option("--target <target>", "release target whose shim to select");
	cli.help();
	const { options } = cli.parse(process.argv, { run: false }) as unknown as {
		options: { dir?: string; target?: string };
	};
	const dir = options.dir;
	const target = options.target;
	if (dir === undefined || target === undefined) throw new Error("pass --dir and --target");
	const selection = await selectNativeAsset(dir, target as Target);
	if (selection.skipped)
		console.log(`SKIP  no prebuilt DLL for ${target}; the loader compiles at launch`);
	else if (selection.path !== undefined) console.log(selection.path);
	else throw new Error("no selection");
}

if (import.meta.main) {
	try {
		await main();
	} catch (error) {
		console.error(
			`native-asset  FAIL  ${error instanceof Error ? error.message : String(error)}`,
		);
		process.exitCode = 1;
	}
}
