/**
 * `FsMutateBackend` over the handle-relative ntdll shim. Every operation takes a HANDLE produced by
 * a verified open, so a parent swapped after approval cannot redirect a syscall. No path is ever
 * re-resolved after `openRoot`, and there is deliberately no path-based fallback: a failure is a
 * classified `FsMutateError` that `fs-mutate-error.ts` turns into a `CrustError`.
 */
import { FsMutateError } from "@/plugins/fs-mutate-error.ts";
import type {
	FileIdentity,
	FsHandle,
	FsMutateBackend,
	FsMutateErrorKind,
} from "@/plugins/fs-mutate-types.ts";
import type { WindowsFsShim } from "./backend-fs.ts";
import { cstring } from "./cstring.ts";
import { compile } from "./ffi.ts";

const STATUS = {
	NOT_FOUND: [0xc0000034, 0xc000003a, 2, 3] as const,
	EXISTS: [0xc0000035, 80] as const,
	OUTSIDE: [0xc0000022, 0xc0000205, 5] as const,
	NOT_EMPTY: [0xc0000101, 145] as const,
	BAD_REQUEST: [0xc0000103, 0xc000000d, 0xc0000106, 87] as const,
};
const SIGNED = new Map<number, FsMutateErrorKind>();
for (const [kind, codes] of [
	["not-found", STATUS.NOT_FOUND],
	["exists", STATUS.EXISTS],
	["outside-scope", STATUS.OUTSIDE],
	["not-empty", STATUS.NOT_EMPTY],
	["bad-request", STATUS.BAD_REQUEST],
] as const) {
	for (const code of codes) SIGNED.set(code | 0, kind);
}

/** One NTSTATUS or Win32 code to one backend kind. Unknown failures stay `io`, never silent success. */
export function statusKind(shim: WindowsFsShim): FsMutateErrorKind {
	return SIGNED.get(shim.shim_fs_status() | 0) ?? "io";
}

function fail(shim: WindowsFsShim, operation: string): never {
	throw new FsMutateError(
		statusKind(shim),
		`fs: ${operation} was refused: ${shim.shim_fs_status()}`,
	);
}

/** A component name is one path entry, never a traversal or another path. */
function component(name: string): Uint8Array {
	if (!name || name.includes("/") || name.includes("\\") || name === "." || name === "..")
		throw new FsMutateError("bad-request", `fs: "${name}" is not one path component`);
	return cstring(name);
}

export class WindowsBackend implements FsMutateBackend {
	constructor(private readonly shim: WindowsFsShim) {}

	async openRoot(path: string): Promise<FsHandle> {
		const handle = this.shim.shim_fs_open_root(cstring(path));
		if (!handle) fail(this.shim, `open ${path}`);
		return handle;
	}

	async openDir(parent: FsHandle, name: string, expected?: FileIdentity): Promise<FsHandle> {
		const handle = this.shim.shim_fs_open_child(parent, component(name), 1);
		if (!handle) fail(this.shim, `open directory ${name}`);
		if (expected !== undefined) {
			const actual = await this.identity(handle);
			if (actual.dev !== expected.dev || actual.ino !== expected.ino) {
				await this.close(handle);
				throw new FsMutateError("outside-scope", `fs: ${name} changed identity`);
			}
		}
		return handle;
	}

	async openFile(
		parent: FsHandle,
		name: string,
		opts: { create: boolean; exclusive: boolean },
	): Promise<FsHandle> {
		const handle = this.shim.shim_fs_open_file(
			parent,
			component(name),
			opts.create && opts.exclusive ? 1 : 0,
		);
		if (!handle) fail(this.shim, `open file ${name}`);
		return handle;
	}

	async identity(handle: FsHandle): Promise<FileIdentity> {
		const out = new Int32Array(4);
		if (!this.shim.shim_fs_identity(handle, out)) fail(this.shim, "read identity");
		const high = (out[1] ?? 0) >>> 0;
		const low = (out[2] ?? 0) >>> 0;
		return { dev: (out[0] ?? 0) >>> 0, ino: high * 0x100000000 + low };
	}

	async isLink(parent: FsHandle, name: string): Promise<boolean> {
		const result = this.shim.shim_fs_is_link(parent, component(name));
		if (result < 0) fail(this.shim, `read link ${name}`);
		return result === 1;
	}

	async write(handle: FsHandle, data: Uint8Array): Promise<number> {
		const written = this.shim.shim_fs_write(handle, data, data.byteLength);
		if (written < 0) fail(this.shim, "write");
		return written;
	}

	async truncate(handle: FsHandle): Promise<void> {
		if (!this.shim.shim_fs_truncate(handle)) fail(this.shim, "truncate");
	}

	async unlink(parent: FsHandle, name: string, directory: boolean): Promise<void> {
		if (!this.shim.shim_fs_unlink(parent, component(name), directory ? 1 : 0))
			fail(this.shim, `unlink ${name}`);
	}

	async rename(from: FsHandle, fromName: string, to: FsHandle, toName: string): Promise<void> {
		if (!this.shim.shim_fs_rename(from, component(fromName), to, component(toName)))
			fail(this.shim, `rename ${fromName} to ${toName}`);
	}

	async mkdir(parent: FsHandle, name: string): Promise<void> {
		if (!this.shim.shim_fs_mkdir(parent, component(name))) fail(this.shim, `mkdir ${name}`);
	}

	async children(
		dir: FsHandle,
	): Promise<Array<{ name: string; link: boolean; directory: boolean }>> {
		const found: Array<{ name: string; link: boolean; directory: boolean }> = [];
		const nameOut = new Uint16Array(512);
		const kindOut = new Int32Array(1);
		for (let index = 0; ; index++) {
			const result = this.shim.shim_fs_children(dir, index, nameOut, nameOut.length, kindOut);
			if (result < 0) fail(this.shim, "list directory");
			if (result === 0) return found;
			let length = 0;
			while (length < nameOut.length && (nameOut[length] ?? 0) !== 0) length++;
			const name = Buffer.from(nameOut.buffer, 0, length * 2).toString("utf16le");
			found.push({ name, link: kindOut[0] === 2, directory: kindOut[0] === 1 });
		}
	}

	async close(handle: FsHandle): Promise<void> {
		this.shim.shim_fs_close(handle);
	}
}

/**
 * The factory the core selects on `win32` by dynamic import. A shim that will not compile throws
 * out of the import, which `fs-mutate.ts` reports as fail-closed rather than retrying a path.
 */
export function createWindowsBackend(shim: WindowsFsShim = compile()): FsMutateBackend {
	if (shim.shim_fs_ready() !== 1)
		throw new FsMutateError(
			"outside-scope",
			"fs: the Windows handle-relative backend is not ready, so scoped mutations refuse instead of falling back to paths",
			shim.shim_fs_status(),
		);
	return new WindowsBackend(shim);
}
