/**
 * Prove the shim the tarball actually ships, not the one in the checkout. A dylib
 * named in the package is `dlopen`ed straight from the unpacked artefact; without
 * one, the shipped shim C source is compiled with TinyCC exactly as a store install
 * would compile it. Both paths end in a real `shim_cls("NSString")` answer, so a
 * package that ships a broken library fails here instead of at first launch.
 */
import { cc, dlopen, FFIType, ptr } from "bun:ffi";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Stage } from "../context.ts";

type NativePath = "bundled" | "compiled";

interface ShimLib {
	symbols: {
		shim_cls(name: number): number;
		shim_name_of_class(cls: number): string;
	};
}

const symbols = {
	shim_cls: { args: [FFIType.ptr], returns: FFIType.ptr },
	shim_name_of_class: { args: [FFIType.ptr], returns: FFIType.cstring },
} as const;

const FLAGS = [
	"-framework",
	"AppKit",
	"-framework",
	"Foundation",
	"-framework",
	"WebKit",
	"-framework",
	"CoreFoundation",
];
const BUNDLED = /(^|\/)libcrust-shim-darwin-(arm64|x64)\.dylib$/;

function reason(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Returns the path taken, which the one-line verdict prints. */
export async function checkNative(stage: Stage, workspace: string): Promise<NativePath> {
	const { check, pkgRoot, listing } = stage;
	const bundled = [...listing].find((path) => BUNDLED.test(path));
	let lib: ShimLib;
	if (bundled !== undefined) {
		try {
			lib = dlopen(join(pkgRoot, bundled), symbols) as unknown as ShimLib;
			check("prebuilt shim dlopens from the packed artefact", true, "", bundled);
		} catch (error) {
			check(
				"prebuilt shim dlopens from the packed artefact",
				false,
				`${bundled}: ${reason(error)}`,
			);
			return "bundled";
		}
	} else {
		const { shimSource } = await import(join(pkgRoot, "src/platform/darwin/shim-source.ts"));
		const { auditSource } = await import(join(pkgRoot, "src/platform/darwin/shim-audit.ts"));
		const source = join(workspace, "shim.c");
		await writeFile(source, auditSource(shimSource as string));
		try {
			lib = cc({ source, flags: FLAGS, symbols }) as unknown as ShimLib;
			check("TinyCC compiles the shipped shim source", true, "", "shim.c");
		} catch (error) {
			check("TinyCC compiles the shipped shim source", false, reason(error));
			return "compiled";
		}
	}

	try {
		const bytes = new TextEncoder().encode("NSString\0");
		const cls = lib.symbols.shim_cls(ptr(bytes));
		const answer = lib.symbols.shim_name_of_class(cls);
		check(
			"the shim answers shim_cls/shim_name_of_class",
			answer === "NSString",
			`got ${answer}`,
			answer,
		);
	} catch (error) {
		check("the shim answers shim_cls/shim_name_of_class", false, reason(error));
	}
	return bundled === undefined ? "compiled" : "bundled";
}
