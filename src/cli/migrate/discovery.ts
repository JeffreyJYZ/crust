/**
 * Bounded source discovery. Follows preload, loadFile/loadURL, script tags, HTML imports, static
 * relative imports, directory requires and resolved glob patterns. Any pattern it cannot resolve
 * produces an explicit shim finding, so a skipped subtree is never reported as a small app.
 */

import { readFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Finding, Role, Source } from "./project.ts";
import { expandGlob } from "./discovery-glob.ts";

const SOURCE_EXT = /\.(?:js|mjs|cjs|ts|tsx|jsx|html?)$/i;
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".github", ".next", "out", ".webpack"]);
const MAX_SOURCES = 240;

interface Ctx {
	dir: string;
	seen: Set<string>;
	sources: Source[];
	skipped: Map<string, Finding>;
	candidates?: number;
}

async function read(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch {
		return undefined;
	}
}

function quoted(line: string, pattern: RegExp, group: number): string[] {
	const found: string[] = [];
	for (const match of line.matchAll(pattern)) {
		const value = match[group];
		if (value && !value.includes("$") && !value.includes(":")) found.push(value);
	}
	return found;
}

const PRELOAD = /(["'])([^"']+\.(?:js|mjs|cjs|ts|tsx|jsx))\1/g;
const LOAD_FILE = /\bloadFile\(\s*(["'])([^"']+\.html?)\1/gi;
const URL_QUOTED = /(["'])([^"']+)\1/g;
const SCRIPT_SRC = /<script[^>]+src\s*=\s*["']([^"']+)["']/gi;
const LINK_IMPORT = /<link[^>]+rel\s*=\s*["']import["'][^>]+href\s*=\s*["']([^"']+)["']/gi;
const LINK_IMPORT_REVERSE = /<link[^>]+href\s*=\s*["']([^"']+)["'][^>]+rel\s*=\s*["']import["']/gi;
const IMPORT = /(?:require\s*\(\s*|from\s*|import\s*\(\s*)(["'])(\.[^"']+)\1/g;
const GLOB = /\bglob\.sync\s*\(/;
const DYNAMIC_REQUIRE = /\brequire\s*\(\s*(?!["'])/;
const LOAD_URL = /\bloadURL\s*\(/;

/**
 * Resolve a reference to a project-relative file. Tries the referring file's directory first, then
 * the project root: an HTML fragment imported into the root document resolves its `require` against
 * that document, not against its own directory.
 */
async function resolveRef(ctx: Ctx, ref: string, base: string): Promise<string | undefined> {
	const rel = ref.replace(/^\.\//, "").replace(/\\/g, "/");
	const variants = SOURCE_EXT.test(rel)
		? [rel]
		: [`${rel.replace(/\/+$/, "")}/index.js`, `${rel}.js`];
	for (const variant of variants) {
		const places = rel.startsWith("/")
			? [variant.replace(/^\/+/, "")]
			: [join(base, variant), variant];
		for (const candidate of places.map((place) => place.replace(/^\.\//, ""))) {
			if (candidate.includes("..")) continue;
			if ((await read(join(ctx.dir, candidate))) !== undefined) return candidate;
		}
	}
	return undefined;
}

async function add(ctx: Ctx, ref: string, role: Role, base: string): Promise<Source | undefined> {
	const full = await resolveRef(ctx, ref, base);
	if (full === undefined || ctx.seen.has(full)) return undefined;
	const content = await read(join(ctx.dir, full));
	if (content === undefined) return undefined;
	const source: Source = { rel: full, text: content, role };
	ctx.seen.add(full);
	ctx.sources.push(source);
	return source;
}

async function candidates(ctx: Ctx): Promise<number> {
	if (ctx.candidates !== undefined) return ctx.candidates;
	let count = 0;
	const walk = async (dir: string): Promise<void> => {
		const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
		for (const entry of entries) {
			if (entry.isDirectory()) {
				if (!SKIP_DIRS.has(entry.name)) await walk(join(dir, entry.name));
			} else if (SOURCE_EXT.test(entry.name)) count++;
		}
	};
	await walk(ctx.dir);
	ctx.candidates = count;
	return count;
}

async function skipped(
	ctx: Ctx,
	key: string,
	pattern: string,
	file: string,
	line: number,
	snippet: string,
): Promise<void> {
	if (ctx.skipped.has(key)) return;
	const missed = Math.max(0, (await candidates(ctx)) - ctx.sources.length);
	ctx.skipped.set(key, {
		file,
		line,
		snippet: snippet.trim().slice(0, 120),
		electron: key,
		verdict: "shim",
		reason: `${pattern} not resolved statically; ${missed} source files not collected`,
		confidence: "low",
	});
}

async function expandPattern(ctx: Ctx, pattern: string, baseRel: string): Promise<void> {
	for (const ref of await expandGlob(resolve(ctx.dir, baseRel), pattern))
		await add(ctx, ref, "main", ".");
}

async function htmlRefs(ctx: Ctx, html: Source): Promise<void> {
	for (const pattern of [SCRIPT_SRC, LINK_IMPORT, LINK_IMPORT_REVERSE]) {
		for (const ref of quoted(html.text, pattern, 1))
			await add(ctx, ref, "renderer", dirname(html.rel));
	}
}

async function process(ctx: Ctx, source: Source): Promise<void> {
	const base = dirname(source.rel);
	const hasGlob = GLOB.test(source.text);
	const lines = source.text.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] ?? "";
		const at = i + 1;
		if (source.role === "main" && /\bpreload\b/i.test(line))
			for (const ref of quoted(line, PRELOAD, 2)) await add(ctx, ref, "preload", base);
		for (const ref of quoted(line, LOAD_FILE, 2)) {
			const html = await add(ctx, ref, "renderer", base);
			if (html) await htmlRefs(ctx, html);
		}
		if (GLOB.test(line)) {
			const pattern = quoted(line, URL_QUOTED, 2).find((value) => value.includes("*"));
			if (pattern) await expandPattern(ctx, pattern, base);
			else await skipped(ctx, "glob.sync", "glob.sync pattern", source.rel, at, line);
		}
		if (LOAD_URL.test(line)) {
			const parts = quoted(line, URL_QUOTED, 2).filter(
				(value) =>
					!value.startsWith("file:") && !value.includes("://") && SOURCE_EXT.test(value),
			);
			const ref = parts.map((value) => value.replace(/^\/+/, "")).join("/");
			if (ref.length > 0) {
				const html = await add(ctx, ref, "renderer", base);
				if (html) await htmlRefs(ctx, html);
			} else {
				await skipped(ctx, "loadURL", "loadURL file URL", source.rel, at, line);
			}
		}
		if (!hasGlob && DYNAMIC_REQUIRE.test(line))
			await skipped(ctx, "require", "require argument", source.rel, at, line);
		for (const ref of quoted(line, IMPORT, 2)) await add(ctx, ref, source.role, base);
	}
	if (source.rel.endsWith(".html")) await htmlRefs(ctx, source);
}

export async function collect(
	dir: string,
	mainRel: string,
	mainText: string,
): Promise<{ sources: Source[]; skipped: Finding[] }> {
	const ctx: Ctx = {
		dir,
		seen: new Set([mainRel]),
		sources: [{ rel: mainRel, text: mainText, role: "main" }],
		skipped: new Map(),
	};
	const queue = [...ctx.sources];
	while (queue.length > 0 && ctx.sources.length < MAX_SOURCES) {
		const source = queue.shift();
		if (!source) break;
		await process(ctx, source);
		for (const next of ctx.sources)
			if (!queue.includes(next) && ctx.sources.indexOf(next) > ctx.sources.indexOf(source))
				queue.push(next);
	}
	return { sources: ctx.sources, skipped: [...ctx.skipped.values()] };
}
