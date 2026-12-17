/**
 * The handle-relative filesystem members of the fake shim, split out of `fake-shim.ts` on the same
 * seam as `fake-style.ts` and `fake-namespaces.ts`: each entry records its call, and every handle
 * is a stable fake number so a test can follow one through the adapter. No Windows call is made, and
 * an unlisted child yields the same `0` as the C enumeration past its last entry.
 */
import type { WindowsShim } from "./backend.ts";
import { text } from "./fake-bytes.ts";

/** The members this module supplies; `fake-shim.ts` spreads them into the whole table. */
export type FakeFsShim = Pick<
	WindowsShim,
	| "shim_fs_ready"
	| "shim_fs_open_root"
	| "shim_fs_open_child"
	| "shim_fs_open_file"
	| "shim_fs_mkdir"
	| "shim_fs_identity"
	| "shim_fs_is_link"
	| "shim_fs_write"
	| "shim_fs_truncate"
	| "shim_fs_unlink"
	| "shim_fs_rename"
	| "shim_fs_children"
	| "shim_fs_close"
	| "shim_fs_status"
>;

export function fakeFs(calls: string[]): FakeFsShim {
	return {
		shim_fs_ready: () => {
			calls.push("fs_ready");
			return 1;
		},
		shim_fs_open_root: (path) => {
			calls.push(`fs_root:${text(path)}`);
			return 200;
		},
		shim_fs_open_child: (root, name, wantDir) => {
			calls.push(`fs_child:${Number(root)}:${text(name)}:${Number(wantDir)}`);
			return 201;
		},
		shim_fs_open_file: (root, name, create) => {
			calls.push(`fs_file:${Number(root)}:${text(name)}:${Number(create)}`);
			return 202;
		},
		shim_fs_mkdir: (root, name) => {
			calls.push(`fs_mkdir:${Number(root)}:${text(name)}`);
			return 1;
		},
		shim_fs_identity: (handle, out) => {
			calls.push(`fs_identity:${Number(handle)}`);
			out[0] = 1;
			out[1] = 0;
			out[2] = Number(handle);
			out[3] = 0;
			return 1;
		},
		shim_fs_is_link: (root, name) => {
			calls.push(`fs_is_link:${Number(root)}:${text(name)}`);
			return 0;
		},
		shim_fs_write: (handle, bytes, length) => {
			calls.push(`fs_write:${Number(handle)}:${Number(length)}`);
			return Number(length);
		},
		shim_fs_truncate: (handle) => {
			calls.push(`fs_truncate:${Number(handle)}`);
			return 1;
		},
		shim_fs_unlink: (root, name, directory) => {
			calls.push(`fs_unlink:${Number(root)}:${text(name)}:${Number(directory)}`);
			return 1;
		},
		shim_fs_rename: (fromRoot, fromName, toRoot, toName) => {
			calls.push(
				`fs_rename:${Number(fromRoot)}:${text(fromName)}:${Number(toRoot)}:${text(toName)}`,
			);
			return 1;
		},
		shim_fs_children: (dir, index) => {
			calls.push(`fs_children:${Number(dir)}:${Number(index)}`);
			return 0;
		},
		shim_fs_close: (handle) => {
			calls.push(`fs_close:${Number(handle)}`);
			return 1;
		},
		shim_fs_status: () => 0,
	};
}
