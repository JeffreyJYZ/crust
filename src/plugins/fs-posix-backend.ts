/**
 * POSIX `FsMutateBackend`. Every address is a verified fd plus one component, so a parent swapped
 * after approval cannot redirect a write, delete, rename or create. No path is re-resolved.
 */
import { FsMutateError } from "./fs-mutate-error.ts";
import type { FileIdentity, FsHandle, FsMutateBackend } from "./fs-mutate-types.ts";
import {
	cstr,
	direntBytes,
	direntName,
	errnoNow,
	flags as C,
	identityOf,
	modeOf,
	S_IFDIR,
	S_IFLNK,
	S_IFMT,
	sym,
	type Fd,
} from "./fs-posix-ffi.ts";

export interface OpenFileOptions {
	create: boolean;
	exclusive: boolean;
}

export interface ListedChild {
	name: string;
	link: boolean;
	directory: boolean;
}

const outside = (name: string): FsMutateError =>
	new FsMutateError("outside-scope", `POSIX backend: ${name} is outside the verified descriptor`);

function mapped(e: number, op: string, name: string, exclusive = false): FsMutateError {
	if (e === C.ENOENT) return new FsMutateError("not-found", `POSIX backend: no ${name}`, e);
	if (e === C.ELOOP || e === C.EACCES || e === C.ENOTDIR || (exclusive && e === C.EEXIST)) {
		return outside(name);
	}
	if (e === C.EEXIST) return new FsMutateError("exists", `POSIX backend: ${name} exists`, e);
	if (e === C.ENOTEMPTY) return new FsMutateError("not-empty", `POSIX backend: ${name}`, e);
	if (e === C.EXDEV || e === C.EISDIR) {
		return new FsMutateError("bad-request", `POSIX backend: ${op} ${name}`, e);
	}
	return new FsMutateError("io", `POSIX backend: ${op} ${name} (errno ${e})`, e);
}

function fail(op: string, name: string, exclusive = false): never {
	throw mapped(errnoNow(), op, name, exclusive);
}

function idOfFd(fd: Fd, name: string): FileIdentity {
	const buf = Buffer.alloc(256);
	if (sym.fstat(fd, buf) !== 0) {
		if (errnoNow() === C.ENOENT)
			throw new FsMutateError("not-found", `POSIX backend: no ${name}`);
		throw outside(name);
	}
	return identityOf(buf);
}

function statAt(parent: Fd, name: string, buf: Buffer): void {
	if (sym.fstatat(parent, cstr(name), buf, C.AT_SYMLINK_NOFOLLOW) !== 0) {
		if (errnoNow() === C.ENOENT)
			throw new FsMutateError("not-found", `POSIX backend: no ${name}`);
		throw outside(name);
	}
}

export const posixFsBackend: FsMutateBackend = {
	async openRoot(path: string): Promise<FsHandle> {
		const fd = sym.open(cstr(path), C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW, 0);
		if (fd < 0) fail("openRoot", path);
		return fd;
	},

	async openDir(parent: FsHandle, name: string, expected?: FileIdentity): Promise<FsHandle> {
		const fd = sym.openat(parent, cstr(name), C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW, 0);
		if (fd < 0) fail("openDir", name);
		if (expected !== undefined) {
			try {
				const found = idOfFd(fd, name);
				if (found.dev !== expected.dev || found.ino !== expected.ino) throw outside(name);
			} catch (error) {
				sym.close(fd);
				throw error;
			}
		}
		return fd;
	},

	async openFile(parent: FsHandle, name: string, opts: OpenFileOptions): Promise<FsHandle> {
		const openFlags =
			C.O_WRONLY |
			C.O_NOFOLLOW |
			(opts.create ? C.O_CREAT : 0) |
			(opts.exclusive ? C.O_EXCL : 0);
		const fd = sym.openat(parent, cstr(name), openFlags, 0);
		if (fd < 0) fail("openFile", name, opts.exclusive);
		// Bun FFI cannot pass open's variadic mode on macOS arm64, so the created fd is 0-perm
		// until fchmod. Setting mode in openat silently produced 0400 or 0000 files. Apply umask
		// here: fchmod bypasses it, and 0666 would leave a world-writable file under umask 022.
		if (opts.create && sym.fchmod(fd, 0o666 & ~process.umask()) !== 0) {
			const e = errnoNow();
			sym.close(fd);
			throw mapped(e, "fchmod", name);
		}
		return fd;
	},

	async identity(handle: FsHandle): Promise<FileIdentity> {
		return idOfFd(handle, "descriptor");
	},

	async isLink(parent: FsHandle, name: string): Promise<boolean> {
		const buf = Buffer.alloc(256);
		if (sym.fstatat(parent, cstr(name), buf, C.AT_SYMLINK_NOFOLLOW) !== 0) return false;
		return (modeOf(buf) & S_IFMT) === S_IFLNK;
	},

	async write(handle: FsHandle, data: Uint8Array): Promise<number> {
		// Bun.write accepts a raw fd at runtime; its types only name paths.
		const writeFd = Bun.write as unknown as (fd: Fd, bytes: Uint8Array) => Promise<number>;
		return await writeFd(handle, data);
	},

	async truncate(handle: FsHandle): Promise<void> {
		if (sym.ftruncate(handle, 0n) !== 0) fail("truncate", "descriptor");
	},

	async unlink(parent: FsHandle, name: string, directory: boolean): Promise<void> {
		if (sym.unlinkat(parent, cstr(name), directory ? C.AT_REMOVEDIR : 0) !== 0) {
			fail("unlink", name);
		}
	},

	async rename(from: FsHandle, fromName: string, to: FsHandle, toName: string): Promise<void> {
		if (sym.renameat(from, cstr(fromName), to, cstr(toName)) !== 0) fail("rename", fromName);
	},

	async mkdir(parent: FsHandle, name: string): Promise<void> {
		if (sym.mkdirat(parent, cstr(name), 0o777) !== 0) fail("mkdir", name);
	},

	async children(dir: FsHandle): Promise<ListedChild[]> {
		const copy = sym.dup(dir);
		if (copy < 0) fail("children", "descriptor");
		const stream = sym.fdopendir(copy);
		if (Number(stream) === 0) {
			const e = errnoNow();
			sym.close(copy);
			throw mapped(e, "children", "descriptor");
		}
		const out: ListedChild[] = [];
		try {
			while (true) {
				const entry = sym.readdir(stream);
				if (Number(entry) === 0) break;
				const name = direntName(direntBytes(entry));
				if (name === "" || name === "." || name === "..") continue;
				const stat = Buffer.alloc(256);
				statAt(dir, name, stat);
				const kind = modeOf(stat) & S_IFMT;
				out.push({ name, link: kind === S_IFLNK, directory: kind === S_IFDIR });
			}
		} finally {
			sym.closedir(stream);
		}
		return out;
	},

	async close(handle: FsHandle): Promise<void> {
		if (sym.close(handle) !== 0) fail("close", "descriptor");
	},
};

/** The name `fs-mutate.ts` probes first; no module state is shared between backends. */
export function createPosixBackend(): FsMutateBackend {
	return posixFsBackend;
}
