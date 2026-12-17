/**
 * Descriptor-relative POSIX libc boundary for `crust:fs`. Bun's FFI reaches libc directly, so no
 * native shim is needed on macOS or Linux. Darwin offsets were measured here; Linux values are
 * asserted against node `stat` by the backend tests on CI.
 */
import { dlopen, FFIType, type Pointer } from "bun:ffi";

export interface FileIdentity {
	dev: number;
	ino: number;
}

/** A plain libc fd, opaque to callers. Only this module interprets it. */
export type Fd = number;

export interface PosixFlags {
	O_RDONLY: number;
	O_WRONLY: number;
	O_DIRECTORY: number;
	O_NOFOLLOW: number;
	O_CREAT: number;
	O_EXCL: number;
	O_TRUNC: number;
	O_NONBLOCK: number;
	AT_SYMLINK_NOFOLLOW: number;
	AT_REMOVEDIR: number;
	ENOENT: number;
	EEXIST: number;
	ELOOP: number;
	EACCES: number;
	ENOTDIR: number;
	ENOTEMPTY: number;
	EXDEV: number;
	EISDIR: number;
	statDevSigned: boolean;
	statModeOffset: number;
	direntNameOffset: number;
}

export const DARWIN: PosixFlags = {
	O_RDONLY: 0,
	O_WRONLY: 1,
	O_DIRECTORY: 0x100000,
	O_NOFOLLOW: 0x100,
	O_CREAT: 0x200,
	O_EXCL: 0x800,
	O_TRUNC: 0x400,
	O_NONBLOCK: 0x4,
	AT_SYMLINK_NOFOLLOW: 0x20,
	AT_REMOVEDIR: 0x80,
	ENOENT: 2,
	EEXIST: 17,
	ELOOP: 62,
	EACCES: 13,
	ENOTDIR: 20,
	ENOTEMPTY: 66,
	EXDEV: 18,
	EISDIR: 21,
	statDevSigned: true,
	statModeOffset: 4,
	direntNameOffset: 21,
};

export const LINUX: PosixFlags = {
	O_RDONLY: 0,
	O_WRONLY: 1,
	O_DIRECTORY: 0x10000,
	O_NOFOLLOW: 0x20000,
	O_CREAT: 0x40,
	O_EXCL: 0x80,
	O_TRUNC: 0x200,
	O_NONBLOCK: 0x800,
	AT_SYMLINK_NOFOLLOW: 0x100,
	AT_REMOVEDIR: 0x200,
	ENOENT: 2,
	EEXIST: 17,
	ELOOP: 40,
	EACCES: 13,
	ENOTDIR: 20,
	ENOTEMPTY: 39,
	EXDEV: 18,
	EISDIR: 21,
	statDevSigned: false,
	statModeOffset: 24,
	direntNameOffset: 19,
};

/** Selected once. win32 has no `*at` calls and must never reach this module. */
export const flags: PosixFlags = process.platform === "linux" ? LINUX : DARWIN;
const errnoName = process.platform === "darwin" ? "__error" : "__errno_location";

const declarations = {
	[errnoName]: { args: [], returns: FFIType.ptr },
	memcpy: { args: [FFIType.ptr, FFIType.ptr, FFIType.u64], returns: FFIType.ptr },
	open: { args: [FFIType.cstring, FFIType.int, FFIType.int], returns: FFIType.int },
	openat: {
		args: [FFIType.int, FFIType.cstring, FFIType.int, FFIType.int],
		returns: FFIType.int,
	},
	fstat: { args: [FFIType.int, FFIType.ptr], returns: FFIType.int },
	fchmod: { args: [FFIType.int, FFIType.int], returns: FFIType.int },
	fstatat: {
		args: [FFIType.int, FFIType.cstring, FFIType.ptr, FFIType.int],
		returns: FFIType.int,
	},
	ftruncate: { args: [FFIType.int, FFIType.i64], returns: FFIType.int },
	unlinkat: { args: [FFIType.int, FFIType.cstring, FFIType.int], returns: FFIType.int },
	renameat: {
		args: [FFIType.int, FFIType.cstring, FFIType.int, FFIType.cstring],
		returns: FFIType.int,
	},
	mkdirat: { args: [FFIType.int, FFIType.cstring, FFIType.int], returns: FFIType.int },
	dup: { args: [FFIType.int], returns: FFIType.int },
	fdopendir: { args: [FFIType.int], returns: FFIType.ptr },
	readdir: { args: [FFIType.ptr], returns: FFIType.ptr },
	closedir: { args: [FFIType.ptr], returns: FFIType.int },
	close: { args: [FFIType.int], returns: FFIType.int },
} as const;

function library(): string {
	if (process.platform === "darwin") return "libSystem.B.dylib";
	try {
		dlopen("libc.so.6", {});
		return "libc.so.6";
	} catch {
		return "libc.so";
	}
}

export const sym = dlopen(library(), declarations).symbols;
const errnoBuf = Buffer.alloc(8);

/** Bun's FFI exposes no errno, so copy the libc thread-local out through memcpy. */
export function errnoNow(): number {
	const getErrno = sym as unknown as Record<string, (() => bigint) | undefined>;
	const fn = getErrno[errnoName];
	if (fn === undefined) throw new Error(`crust: libc has no ${errnoName}`);
	const ptr = fn();
	sym.memcpy(errnoBuf, ptr, 4);
	return errnoBuf.readInt32LE(0);
}

/** NUL-terminated buffer: cstring args must never be raw JS strings with embedded state. */
export function cstr(value: string): Buffer {
	return Buffer.from(`${value}\0`, "utf8");
}

export function identityOf(buf: Buffer): FileIdentity {
	const dev = flags.statDevSigned ? buf.readInt32LE(0) : Number(buf.readBigUInt64LE(0));
	return { dev, ino: Number(buf.readBigUInt64LE(8)) };
}

export function modeOf(buf: Buffer): number {
	return flags.statModeOffset === 4 ? buf.readUInt16LE(4) : buf.readUInt32LE(24);
}

const direntHeader = Buffer.alloc(18);

/** Copy one record of exactly d_reclen bytes; a fixed 2048-byte read over-reads adjacent heap. */
export function direntBytes(entry: bigint | Pointer | null): Buffer {
	sym.memcpy(direntHeader, entry, direntHeader.length);
	const length = direntHeader.readUInt16LE(16);
	if (length < flags.direntNameOffset + 1 || length > 2048) return Buffer.alloc(0);
	const bytes = Buffer.alloc(length);
	sym.memcpy(bytes, entry, length);
	return bytes;
}

export function direntName(buf: Buffer): string {
	const start = flags.direntNameOffset;
	const end = buf.indexOf(0, start);
	return end < start ? "" : buf.toString("utf8", start, end);
}

export const S_IFMT = 0o170000;
export const S_IFLNK = 0o120000;
export const S_IFDIR = 0o040000;
