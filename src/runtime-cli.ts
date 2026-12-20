/** The CLI body of `runtime.ts`, split so the entry file stays under the line cap. */

import { exists } from "node:fs/promises";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { parseRuntimeArgs, registerShutdownSignals } from "./runtime-process.ts";
import { startApp } from "./runtime.ts";

/** Run `crust dev`'s backend from the command line. `runtime.ts` owns the `import.meta.main` gate. */
export function runRuntimeCli(argv: readonly string[] = process.argv.slice(2)): void {
	const args = parseRuntimeArgs(argv);
	// `crust dev` restarts by killing this process, and a window closing kills it from the
	// platform side; both should end the process cleanly, not 130/143.
	registerShutdownSignals();
	startApp(args).catch((error: unknown) => {
		const text = error instanceof Error ? error.message : String(error);
		console.error(`crust: ${text}`);
		process.exitCode = 1;
	});
}

/**
 * Run a file as a Bun script inside a compiled crust binary, the replacement for the
 * old `BUN_BE_BUN=1` interpreter path that Bun 1.5's `--trim` removed. A file named
 * `runtime.ts` must use the *same module instance* as the app's `main.ts`, so it is
 * imported from disk rather than going through the embedded copy (which would split
 * the `app` singleton and leave the bridge unstarted).
 */
export async function runCompiledRuntime(argv: readonly string[]): Promise<void> {
	const file = argv[0];
	if (file !== undefined && (await exists(file))) {
		registerShutdownSignals();
		if (basename(file) === "runtime.ts") {
			const mod = (await import(pathToFileURL(file).href)) as {
				startApp: (options: { configPath?: string; entry?: string }) => Promise<unknown>;
			};
			const args = parseRuntimeArgs(argv.slice(1));
			mod.startApp(args).catch((error: unknown) => {
				const text = error instanceof Error ? error.message : String(error);
				console.error(`crust: ${text}`);
				process.exitCode = 1;
			});
			return;
		}
		await import(pathToFileURL(file).href);
		return;
	}
	runRuntimeCli(argv);
}
