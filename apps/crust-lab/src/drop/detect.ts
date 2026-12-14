export type ProjectKind = "electron" | "static" | "unknown";

export interface Detection {
	kind: ProjectKind;
	reason: string;
}

export function detectProject(files: string[], packageJsonText?: string): Detection {
	const set = new Set(files);
	if (packageJsonText) {
		try {
			const pkg = JSON.parse(packageJsonText) as {
				name?: string;
				main?: string;
				dependencies?: Record<string, string>;
				devDependencies?: Record<string, string>;
			};
			const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
			if (Object.prototype.hasOwnProperty.call(deps, "electron")) {
				const main = pkg.main ?? "";
				const isSource = /\.(js|ts|mjs|cjs|jsx|tsx)$/.test(main);
				if (isSource) {
					return { kind: "electron", reason: "electron in dependencies, main is a source file" };
				}
				return { kind: "unknown", reason: "electron declared but main is not a source file" };
			}
		} catch {
			// fall through
		}
	}
	if (set.has("index.html")) return { kind: "static", reason: "index.html at root" };
	const dirs = new Set<string>();
	for (const f of files) {
		const m = f.match(/^([^/]+)\/index\.html$/);
		if (m) dirs.add(m[1]);
	}
	if (dirs.size === 1) {
		return { kind: "static", reason: "index.html one level down in a single directory" };
	}
	if (dirs.size > 1) {
		return { kind: "unknown", reason: "index.html in multiple directories" };
	}
	return { kind: "unknown", reason: "no index.html and no electron dependency" };
}

export function hasIndexAnywhere(files: string[]): boolean {
	if (files.includes("index.html")) return true;
	return files.some((f) => /(^|\/)index\.html$/.test(f));
}