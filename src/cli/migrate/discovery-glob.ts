/** Expand a simple `glob.sync` pattern (`*`, `**`, `?`) into relative source paths. */

import { readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const SOURCE_EXT = /\.(?:js|mjs|cjs|ts|tsx|jsx|html?)$/i;
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".github", ".next", "out", ".webpack"]);
const MAX_GLOB = 200;

const wildcard = (pattern: string, name: string): boolean => {
	const source = pattern
		.replace(/[.+^${}()|[\]\\]/g, "\\$&")
		.replace(/\*/g, ".*")
		.replace(/\?/g, ".");
	return new RegExp(`^${source}$`).test(name);
};

export async function expandGlob(root: string, pattern: string): Promise<string[]> {
	const segments = pattern.replace(/^\.\//, "").split("/").filter(Boolean);
	const out: string[] = [];
	const walk = async (current: string, index: number): Promise<void> => {
		if (out.length >= MAX_GLOB || index > segments.length || index > 8) return;
		const segment = segments[index];
		if (segment === undefined) {
			if (SOURCE_EXT.test(current)) out.push(relative(root, current));
			return;
		}
		if (segment === "**") {
			await walk(current, index + 1);
			const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
			for (const entry of entries)
				if (entry.isDirectory() && !SKIP_DIRS.has(entry.name))
					await walk(join(current, entry.name), index);
			return;
		}
		if (segment.includes("*")) {
			const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
			for (const entry of entries) {
				if (entry.name.startsWith(".") || !wildcard(segment, entry.name)) continue;
				if (entry.isDirectory()) await walk(join(current, entry.name), index + 1);
				else if (SOURCE_EXT.test(entry.name))
					out.push(relative(root, join(current, entry.name)));
			}
			return;
		}
		await walk(join(current, segment), index + 1);
	};
	await walk(resolve(root), 0);
	return out;
}
