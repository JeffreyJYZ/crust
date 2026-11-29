/**
 * Hand the resolved shim to the right bundle shape. macOS nests code in
 * `Contents/Frameworks`; Linux and Windows look beside the flat executable. Both
 * are fed by the one resolution decision, so no platform can invent a second order.
 */
import { chmod, copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assembleApp, type AssembleAppOptions, type AssembledApp } from "./app.ts";
import { shimLibraryName } from "./native.ts";
import { resolveNativeLibrary, type ResolveNativeDeps } from "./native-resolve.ts";

export interface PlaceNativeDeps extends ResolveNativeDeps {
	/** Compiled binary, before the macOS `.app` is assembled around it. */
	binary: string;
	app: Omit<AssembleAppOptions, "binary" | "outDir">;
	/** `bundlesApp(process.platform)`, injected so the placement is testable anywhere. */
	bundles: boolean;
}

export interface NativePlacement {
	assembled?: AssembledApp;
	summary: string;
	path?: string;
}

export async function resolveAndPlaceNative(deps: PlaceNativeDeps): Promise<NativePlacement> {
	const resolved = await resolveNativeLibrary(deps);
	if (!deps.bundles) {
		if (resolved.path !== undefined) {
			const name = shimLibraryName(deps.platform, deps.arch);
			if (name !== undefined) {
				const target = join(dirname(deps.binary), name);
				await copyFile(resolved.path, target);
				await chmod(target, 0o755);
			}
		}
		return { summary: resolved.summary, path: resolved.path };
	}
	const assembled = await assembleApp({
		...deps.app,
		binary: deps.binary,
		outDir: deps.outDir,
		nativeLibrary: resolved.path,
	});
	return { assembled, summary: resolved.summary, path: assembled.nativeLibraryPath };
}
