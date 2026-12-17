/**
 * The handle-relative filesystem shim, as `ffi-fs.ts` declares it. Every handle is an opaque number,
 * every name a NUL-terminated UTF-8 buffer from `cstring()`, every out parameter a caller-owned
 * typed array. No NT structure crosses this boundary by value.
 *
 * Kept in its own interface so `WindowsShim` can extend it without the window layer having to name
 * any filesystem member, and so the symbols table can be cross-checked against one contract.
 */
export interface WindowsFsShim {
	/** 1 when every Win32 and ntdll entry point the backend calls resolved. */
	shim_fs_ready(): number;
	/** A verified root HANDLE, or 0. The prefix is opened by path exactly once here. */
	shim_fs_open_root(path: Uint8Array): number;
	/** Root-relative component opens with FILE_OPEN_REPARSE_POINT; 0 on refusal. */
	shim_fs_open_child(root: number, name: Uint8Array, wantDir: number): number;
	/** `create` selects exclusive FILE_CREATE; an existing file is never truncated on open. */
	shim_fs_open_file(root: number, name: Uint8Array, create: number): number;
	shim_fs_mkdir(root: number, name: Uint8Array): number;
	/** out[0] volume serial, out[1] index high, out[2] index low, out[3] attributes. */
	shim_fs_identity(handle: number, out: Int32Array): number;
	/** 1 a junction or symlink, 0 an ordinary entry, -1 it could not be opened. */
	shim_fs_is_link(root: number, name: Uint8Array): number;
	/** Bytes written on a verified handle, or -1. */
	shim_fs_write(handle: number, bytes: Uint8Array, length: number): number;
	shim_fs_truncate(handle: number): number;
	shim_fs_unlink(root: number, name: Uint8Array, directory: number): number;
	/** ReplaceIfExists is set: the destination entry is replaced, never written through. */
	shim_fs_rename(
		fromRoot: number,
		fromName: Uint8Array,
		toRoot: number,
		toName: Uint8Array,
	): number;
	/** 1 name written, 0 past the last entry, -1 the query failed. kind: 1 dir, 2 link, 0 file. */
	shim_fs_children(
		dir: number,
		index: number,
		nameOut: Uint16Array,
		cap: number,
		kindOut: Int32Array,
	): number;
	shim_fs_close(handle: number): number;
	/** The last NTSTATUS or Win32 error, signed; 0 after a successful call. */
	shim_fs_status(): number;
}
