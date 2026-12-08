/**
 * Count the modules the shipped fixture entry evaluates before its first
 * line, statically: every distinct source file reached by a runtime static
 * import or re-export from the entry. Type-only imports erase at compile
 * time and dynamic `import()` runs after the first line, so neither counts;
 * bare package and `node:`/`bun:` specifiers are not crust modules and do
 * not count either. This is the load-insensitive stand-in for the compiled
 * entry stamp on `perf/startup-eval` (87 modules after its entry-graph
 * fixes, `2e393204`): a barrel import added to the entry graph moves this
 * number on CI without launching anything.
 *
 *   bun scripts/perf/startup-module-count.ts [--root <dir>] [--entry <path>]
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cac } from "cac";

/** Extensions an extensionless specifier can resolve to, in the order the bundler tries them. */
const EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"] as const;

function resolveFile(path: string): string | undefined {
	const candidates = [
		path,
		...EXTENSIONS.map((ext) => `${path}${ext}`),
		...EXTENSIONS.map((ext) => join(path, `index${ext}`)),
	];
	for (const candidate of candidates) {
		if (existsSync(candidate) && statSync(candidate).isFile()) return resolve(candidate);
	}
	return undefined;
}

/** The `crust` package exports, read from the root manifest so a rename cannot stale this table. */
function crustExports(root: string): Map<string, string> {
	const contracts = new Map<string, string>([
		["crust", "src/index.ts"],
		["crust/plugin", "src/plugins/index.ts"],
	]);
	try {
		const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
			exports?: Record<string, string>;
		};
		for (const [specifier, target] of Object.entries(manifest.exports ?? {})) {
			if (typeof target === "string" && target.startsWith("./")) {
				contracts.set(
					specifier === "." ? "crust" : `crust/${specifier.slice(2)}`,
					target.slice(2),
				);
			}
		}
	} catch {
		// The defaults above stand when the manifest is unreadable.
	}
	return contracts;
}

function resolveSpecifier(
	specifier: string,
	fromFile: string,
	root: string,
	contracts: ReadonlyMap<string, string>,
): string | undefined {
	if (
		specifier.startsWith("node:") ||
		specifier.startsWith("bun:") ||
		specifier.startsWith("data:")
	) {
		return undefined;
	}
	const contracted = contracts.get(specifier);
	if (contracted !== undefined) return resolveFile(join(root, contracted));
	if (specifier.startsWith("@/")) return resolveFile(join(root, "src", specifier.slice(2)));
	if (specifier.startsWith(".")) return resolveFile(resolve(dirname(fromFile), specifier));
	if (specifier.startsWith("/")) return resolveFile(specifier);
	return undefined;
}

// Runtime static forms only. The lookahead drops `import type` and
// `export type ... from`; dynamic `import()` never matches either shape.
const STATIC_FROM = /^\s*(?:import|export)\s+(?!type[\s{*])[^'";]*?\bfrom\s*['"]([^'"]+)['"]/gm;
const SIDE_EFFECT = /^\s*import\s*['"]([^'"]+)['"]/gm;

/** Every distinct file a static runtime import graph reaches from `entry`, entry included. */
export function entryModuleFiles(entryPath: string, root: string): Set<string> {
	const contracts = crustExports(root);
	const seen = new Set<string>();
	const queue = [resolve(entryPath)];
	while (queue.length > 0) {
		const file = queue.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		let text = "";
		try {
			text = readFileSync(file, "utf8");
		} catch {
			continue;
		}
		for (const pattern of [STATIC_FROM, SIDE_EFFECT]) {
			for (const match of text.matchAll(pattern)) {
				const target = resolveSpecifier(match[1] as string, file, root, contracts);
				if (target !== undefined && !seen.has(target)) queue.push(target);
			}
		}
	}
	return seen;
}

/** How many modules `entryPath` evaluates before its first line, by the static rule above. */
export function countEntryModules(entryPath: string, root: string): number {
	return entryModuleFiles(entryPath, root).size;
}

if (import.meta.main) {
	const cli = cac("startup-module-count");
	cli.option("--root <dir>", "repo root the entry and aliases resolve against", {
		default: resolve(import.meta.dir, "../.."),
	});
	cli.option("--entry <path>", "entry file to count from", { default: "" });
	cli.help();
	const parsed = cli.parse();
	const root = resolve(String(parsed.options.root));
	const entry =
		String(parsed.options.entry ?? "") ||
		join(root, "scripts/perf/fixtures/startup-app/main.ts");
	console.log(String(countEntryModules(entry, root)));
}
