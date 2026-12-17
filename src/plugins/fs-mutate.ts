/**
 * Lazy, per-platform selection of the native mutation backend. The platform modules are imported
 * only for a scoped plugin and only on first use: an unscoped `fs` keeps its path-based behaviour,
 * and no AppKit, GTK or Windows module is loaded on the wrong platform.
 *
 * A failed or unavailable module is a closed scope, never a path-based retry. The imports are
 * literal so a bundler can include both platform backends without an eager cross-platform load.
 */

import { backendUnavailable } from "./fs-mutate-error.ts";
import type { BackendFactory, FsMutateBackend, ScopedPath } from "./fs-mutate-types.ts";

const FACTORY_NAMES = [
	"createPosixBackend",
	"createWindowsBackend",
	"posixBackend",
	"windowsBackend",
	"createBackend",
];

function pickFactory(module: Record<string, unknown>): BackendFactory | undefined {
	for (const name of FACTORY_NAMES) {
		const candidate = module[name];
		if (typeof candidate === "function") return candidate as BackendFactory;
	}
	const fallback = module.default;
	return typeof fallback === "function" ? (fallback as BackendFactory) : undefined;
}

async function loadNative(): Promise<FsMutateBackend | undefined> {
	try {
		const module: Record<string, unknown> =
			process.platform === "win32"
				? await import("../platform/windows/fs-mutate.ts")
				: await import("./fs-posix-backend.ts");
		const factory = pickFactory(module);
		return factory === undefined ? undefined : factory();
	} catch {
		return undefined;
	}
}

let native: Promise<FsMutateBackend | undefined> | undefined;

/**
 * An explicit backend wins (tests inject a deterministic fake). A scoped plugin with none gets the
 * native backend once. An unscoped plugin gets `undefined` and keeps the path-based commands.
 */
export async function resolveBackend(
	scopedPath: ScopedPath,
	explicit?: FsMutateBackend,
): Promise<FsMutateBackend | undefined> {
	if (scopedPath.prefix === undefined) return undefined;
	if (explicit !== undefined) return explicit;
	native ??= loadNative();
	const backend = await native;
	if (backend === undefined) backendUnavailable(scopedPath.approved);
	return backend;
}
