/**
 * Contract between the scoped `crust:fs` core and the native mutation backends. The core owns
 * scope decisions and the canonical component walk; a backend owns only descriptor-relative
 * syscalls. Both POSIX (fd + `*at`) and Windows (handle + ntdll) implement the same interface, so
 * neither a path nor a platform type crosses this boundary.
 */

/** dev/ino captured at approval and compared against every descriptor before a mutation. */
export interface FileIdentity {
	dev: number;
	ino: number;
}

/**
 * Backend-owned handle. Narrowed from the design's "opaque" type to `number` because both
 * backends carry integers: a POSIX fd, or a Win32 `HANDLE` returned by `bun:ffi` as a number.
 * A backend owns creation and release; the core only passes handles back to that backend.
 */
export type FsHandle = number;

/** One canonical parent component, outer first, with the identity captured at approval. */
export interface ChainComponent {
	name: string;
	identity: FileIdentity;
}

/** A caller path plus everything the core needs to verify a mutation before it runs. */
export interface ScopedPath {
	/** The caller's lexical path, used only in result shapes and messages. */
	path: string;
	/** The canonical path the scope approved. Leaf is NOT resolved for remove/rename. */
	approved: string;
	/** Re-verify path and identity for the still path-based commands (reads, stat, mkdir). */
	guard: () => Promise<void>;
	/** Identity of the approved leaf when it existed at approval time. */
	fileIdentity?: FileIdentity;
	/** Longest configured prefix containing the canonical parent, if the plugin is scoped. */
	prefix?: string;
	/** Identity of that prefix, captured at approval. */
	prefixIdentity?: FileIdentity;
	/** Canonical parent of `approved`, with symlinked ancestors already resolved. */
	parent: string;
	/** Final component of `approved`; never addressed by a path in a scoped mutation. */
	leaf: string;
	/** Existing components from `prefix` to `parent`, outer first. */
	chain: ChainComponent[];
	/** Missing components from the end of `chain` to `parent`, created descriptor-relatively. */
	missing: string[];
}

/**
 * Descriptor-relative operations. Every method taking a handle must act on that handle, never
 * re-open a path. `openDir`/`openFile` must refuse a symlink in the named component; the leaf is
 * never followed by `unlink`/`rename`. Every successful open is released by the core with `close`.
 */
export interface FsMutateBackend {
	openRoot(path: string): Promise<FsHandle>;
	openDir(parent: FsHandle, name: string, expected?: FileIdentity): Promise<FsHandle>;
	openFile(
		parent: FsHandle,
		name: string,
		opts: { create: boolean; exclusive: boolean },
	): Promise<FsHandle>;
	identity(handle: FsHandle): Promise<FileIdentity>;
	isLink(parent: FsHandle, name: string): Promise<boolean>;
	write(handle: FsHandle, data: Uint8Array): Promise<number>;
	truncate(handle: FsHandle): Promise<void>;
	unlink(parent: FsHandle, name: string, directory: boolean): Promise<void>;
	rename(from: FsHandle, fromName: string, to: FsHandle, toName: string): Promise<void>;
	mkdir(parent: FsHandle, name: string): Promise<void>;
	children(dir: FsHandle): Promise<Array<{ name: string; link: boolean; directory: boolean }>>;
	close(handle: FsHandle): Promise<void>;
}

/** Backend failures are classified here and mapped to `CrustError` codes by `fs-mutate-error.ts`. */
export type FsMutateErrorKind =
	"outside-scope" | "not-found" | "bad-request" | "exists" | "not-empty" | "io";

/** A backend may throw this, or any error carrying `kind` and/or a filesystem `code`. */
export interface FsMutateErrorInfo {
	readonly kind: FsMutateErrorKind;
	readonly code?: string | number;
}

/** The lazy platform modules export one of these factory names; the core tries the common set. */
export type BackendFactory = () => FsMutateBackend;
