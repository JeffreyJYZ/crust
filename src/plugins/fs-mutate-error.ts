/**
 * One translation point from backend failures to the `CrustError` codes `crust:fs` already
 * promises. A backend reports a classified kind (or a raw errno/Win32 code); the surface never
 * leaks a platform-specific error object to a page.
 */

import { CrustError } from "../bridge/errors";
import { outsideScope } from "./fs-scope-path.ts";
import type { FsMutateErrorInfo, FsMutateErrorKind } from "./fs-mutate-types.ts";

/** A backend raises this instead of a raw errno, so the kind survives every await boundary. */
export class FsMutateError extends Error implements FsMutateErrorInfo {
	readonly kind: FsMutateErrorKind;
	readonly code?: string | number;

	constructor(kind: FsMutateErrorKind, message: string, code?: string | number) {
		super(message);
		this.name = "FsMutateError";
		this.kind = kind;
		this.code = code;
	}
}

/** Fail closed: a scoped plugin with no backend must never re-resolve the path instead. */
export function backendUnavailable(path: string): never {
	throw new CrustError(
		"outside-scope",
		`fs: ${path} cannot be mutated: no descriptor-relative backend is available, so the command refuses instead of falling back to a path that could be swapped`,
	);
}

function kindOf(error: unknown): FsMutateErrorKind | undefined {
	const info = error as Partial<FsMutateErrorInfo> | undefined;
	if (info?.kind !== undefined) return info.kind;
	const code = (error as { code?: string | number } | undefined)?.code;
	if (typeof code !== "string") return undefined;
	switch (code) {
		case "ENOENT":
			return "not-found";
		case "EEXIST":
			return "exists";
		case "ENOTEMPTY":
		case "EXDEV":
		case "EISDIR":
		case "ENOTDIR":
			return "bad-request";
		case "ELOOP":
		case "EACCES":
		case "EPERM":
			return "outside-scope";
		default:
			return undefined;
	}
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Translate a backend failure, always throwing. An existing `CrustError` passes through, so a
 * scope refusal raised by the core is not rewritten into a different code.
 */
export function fromBackendError(error: unknown, path: string, command: string): never {
	if (error instanceof CrustError) throw error;
	const kind = kindOf(error);
	if (kind === undefined) throw error;
	const message = messageOf(error);
	switch (kind) {
		case "outside-scope":
			throw outsideScope(path);
		case "not-found":
			throw new CrustError("not-found", `fs.${command}: no path at ${path}`);
		case "exists":
			// Only the exclusive create of an approved-but-missing leaf raises this. The POSIX
			// backend already reports that collision as outside-scope; mapping it to bad-request
			// here would give Windows a different answer for the same redirected create.
			throw outsideScope(path);
		case "not-empty":
		case "bad-request":
			throw new CrustError("bad-request", `fs.${command}: ${message}`);
		case "io":
			throw new CrustError("handler-error", `fs.${command}: ${message}`);
	}
}
