/**
 * Author-loop guard for the `dist/native` override. A developer who edits a shim `.c` and
 * forgets `bun run build:native` would otherwise have `crust build` bundle yesterday's dylib
 * and a live test measure the old behaviour. This is deliberately build-time only: the
 * versioned cache and release assets are correct for their tag and are never compared.
 */
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

export const STALE_NATIVE_ENV = "CRUST_ALLOW_STALE_NATIVE";
export const REBUILD_COMMAND = "bun run build:native";

/** Named refusal, so a caller can catch it without matching message text. */
export class StaleNativeError extends Error {
	constructor(artefact: string, source: string) {
		super(
			`crust: stale native artefact ${artefact} is older than shim source ${source}; ` +
				`rebuild with \`${REBUILD_COMMAND}\` ` +
				`(or set ${STALE_NATIVE_ENV}=1 to proceed with a warning)`,
		);
		this.name = "StaleNativeError";
	}
}

/** Where this platform's shim sources live, relative to the guard module. */
export function shimSourceDir(platform: NodeJS.Platform): string | undefined {
	const folder =
		platform === "darwin"
			? "darwin"
			: platform === "linux"
				? "linux"
				: platform === "win32"
					? "windows"
					: undefined;
	return folder === undefined
		? undefined
		: join(import.meta.dir, "..", "platform", folder, "shim");
}

interface NewestSource {
	path: string;
	mtimeMs: number;
}

/** Newest `.c` under a directory, recursing into subfolders such as darwin's `shim/downloads`. */
async function newestSource(dir: string): Promise<NewestSource | undefined> {
	let entries;
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch {
		return undefined; // an installed/compiled crust has no source tree to compare against
	}
	let best: NewestSource | undefined;
	for (const entry of entries) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			const nested = await newestSource(path);
			if (nested !== undefined && (best === undefined || nested.mtimeMs > best.mtimeMs))
				best = nested;
		} else if (entry.isFile() && entry.name.endsWith(".c")) {
			const info = await stat(path).catch(() => undefined);
			if (info?.isFile() === true && (best === undefined || info.mtimeMs > best.mtimeMs))
				best = { path, mtimeMs: info.mtimeMs };
		}
	}
	return best;
}

export interface StaleGuardDeps {
	artefact: string;
	/** Injected by tests; defaults to this crust package's own shim sources. */
	sourceDir?: string;
	/** Injected by tests; defaults to the env var read once here. */
	allowStale?: boolean;
	print?: (line: string) => void;
}

/**
 * Refuse a `dist/native` artefact older than any shim source. No source tree and no artefact
 * mean no comparison — an installed crust on a compiled path is never refused by this guard.
 */
export async function assertFreshDistNative(deps: StaleGuardDeps): Promise<void> {
	const dir = deps.sourceDir ?? shimSourceDir(process.platform);
	if (dir === undefined) return;
	const artefact = await stat(deps.artefact).catch(() => undefined);
	if (artefact?.isFile() !== true) return;
	const newest = await newestSource(dir);
	if (newest === undefined || newest.mtimeMs <= artefact.mtimeMs) return;
	const detail = `${deps.artefact} is older than shim source ${newest.path}`;
	const allowed = deps.allowStale ?? process.env[STALE_NATIVE_ENV] === "1";
	if (allowed) {
		deps.print?.(
			`crust: warning — stale native artefact ${detail}; proceeding because ${STALE_NATIVE_ENV}=1; ` +
				`rebuild with ${REBUILD_COMMAND}`,
		);
		return;
	}
	throw new StaleNativeError(deps.artefact, newest.path);
}
