/**
 * What the Windows handle-relative backend says about itself, read from its own source, plus its
 * adapter's contract exercised against a fake shim. Nothing here runs Win32: `49_fs_core.c` and
 * `49_fs_ops.c` are source claims, and the real junction swap is `fs-scope-swap.win.test.ts` on the
 * Windows runner. The point is that a path-based fallback or an unmapped NTSTATUS cannot sneak in
 * behind a green macOS gate.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WindowsFsShim } from "./backend-fs.ts";
import { statusKind, WindowsBackend } from "./fs-mutate.ts";
import { fakeShim as sharedFakeShim } from "./fake-shim.ts";
import { fsSymbols } from "./ffi-fs.ts";
import { PREFLIGHT } from "./preflight.ts";
import { readShimPart, SHIM_PART_NAMES, SHIM_PART_PATHS } from "./shim-source.ts";

const HERE = import.meta.dir;
const CORE = readShimPart("49_fs_core.c");
const OPS = readShimPart("49_fs_ops.c");
const CODE = `${CORE}\n${OPS}`
	.split("\n")
	.filter((line) => !line.trim().startsWith("//"))
	.join("\n");

function fakeShim(status: { value: number }, failChild = false): WindowsFsShim {
	const ok = () => 1;
	return {
		shim_fs_ready: ok,
		shim_fs_open_root: () => 7,
		shim_fs_open_child: () => (failChild ? 0 : 8),
		shim_fs_open_file: () => 9,
		shim_fs_mkdir: ok,
		shim_fs_identity: (_handle, out) => {
			out[0] = 11;
			out[1] = 1;
			out[2] = 2;
			out[3] = 16;
			return 1;
		},
		shim_fs_is_link: () => 0,
		shim_fs_write: () => 5,
		shim_fs_truncate: ok,
		shim_fs_unlink: ok,
		shim_fs_rename: ok,
		shim_fs_children: (dir, index, out, cap, kind) => {
			if (index !== 0) return 0;
			out.set("leaf".split("").map((c) => c.charCodeAt(0)));
			kind[0] = 1;
			return 1;
		},
		shim_fs_close: ok,
		shim_fs_status: () => status.value,
	};
}

describe("the two new shim parts", () => {
	test("registered in source order, core before ops", () => {
		expect(SHIM_PART_NAMES).toContain("49_fs_core.c");
		expect(SHIM_PART_NAMES).toContain("49_fs_ops.c");
		expect(SHIM_PART_NAMES.indexOf("49_fs_core.c")).toBeLessThan(
			SHIM_PART_NAMES.indexOf("49_fs_ops.c"),
		);
		expect(SHIM_PART_PATHS).toContain("src/platform/windows/shim/49_fs_core.c");
		expect(SHIM_PART_PATHS).toContain("src/platform/windows/shim/49_fs_ops.c");
	});

	test("every component opens from a handle with reparse points refused", () => {
		expect(CORE).toContain("attrs.root = root;");
		expect(CODE).toContain("SHIM_FS_OPEN_REPARSE_POINT");
		expect(CORE).toContain("#define SHIM_FS_OPEN_REPARSE_POINT 0x00200000u");
		// 0x200 is FILE_NO_EA_KNOWLEDGE. NtCreateFile rejects it with FILE_DIRECTORY_FILE, and it
		// never opened the link itself, so neither the open nor the root check worked on Windows.
		expect(CORE).not.toContain("#define SHIM_FS_OPEN_REPARSE_POINT 0x00000200u");
		expect(CORE).toContain("attrs.attrs = SHIM_FS_OBJ_CASE_INSENSITIVE;");
		expect(CORE).toContain("SHIM_FS_TRAVERSE");
		expect(CORE).toContain("SHIM_FS_LIST_DIRECTORY");
		expect(OPS).toContain("SHIM_FS_TRAVERSE");
		expect(OPS).toContain("SHIM_FS_LIST_DIRECTORY");
		expect(CODE).toContain("NtCreateFile(");
		expect(CODE).not.toContain("DeleteFileW");
		expect(CODE).not.toContain("NtCreateFileEx");
	});

	test("mutations are issued by handle, enumeration restarts on the directory handle", () => {
		expect(OPS).toContain("SHIM_FS_DISPOSITION_INFO");
		expect(OPS).toContain("SHIM_FS_RENAME_INFO");
		expect(OPS).toContain("NtQueryDirectoryFile(");
		expect(OPS).toContain("SHIM_FS_FULL_DIR_INFO, 0, 0, 1);");
	});

	test("every new binding has a preflight entry", () => {
		const binds = readShimPart("12_win32.c");
		const bound = [...binds.matchAll(/SHIM_BIND\((g_\w+),\s*(\w+)\)/g)].map(
			(match) => `${match[1] === "g_ntdll" ? "ntdll.dll" : "kernel32.dll"}!${match[2]}`,
		);
		const fsBound = bound.filter((name) =>
			/Nt(CreateFile|WriteFile|QueryDirectoryFile|SetInformationFile)|CreateFileW|GetFileInformationByHandle|CloseHandle|GetProcessHeap|HeapAlloc|HeapFree/.test(
				name,
			),
		);
		expect(fsBound).toHaveLength(10);
		for (const name of fsBound) {
			expect(PREFLIGHT.some((entry) => `${entry.module}!${entry.symbol}` === name)).toBe(
				true,
			);
		}
	});

	test("files stay under the 200-line cap", () => {
		for (const name of [
			"shim/49_fs_core.c",
			"shim/49_fs_ops.c",
			"backend-fs.ts",
			"ffi-fs.ts",
			"fs-mutate.ts",
		]) {
			const text = readFileSync(join(HERE, name), "utf8");
			const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
			expect(lines, `${name} is ${lines} lines`).toBeLessThanOrEqual(200);
		}
	});
});

describe("the FFI table and the backend adapter", () => {
	test("every declared symbol is a callable member of the shim interface", () => {
		const contract = readFileSync(join(HERE, "backend-fs.ts"), "utf8");
		for (const name of Object.keys(fsSymbols)) {
			expect(contract, `${name} has no interface member`).toContain(`\t${name}(`);
		}
	});

	test("identity folds the two file-index halves without losing the high word", async () => {
		const backend = new WindowsBackend(fakeShim({ value: 0 }));
		expect(await backend.identity(7)).toEqual({ dev: 11, ino: 0x100000002 });
	});

	test("children decode UTF-16 names and directory kind", async () => {
		const backend = new WindowsBackend(fakeShim({ value: 0 }));
		expect(await backend.children(7)).toEqual([{ name: "leaf", link: false, directory: true }]);
	});

	test("a refused open keeps its NTSTATUS kind instead of falling back to a path", async () => {
		const status = { value: 0xc0000034 | 0 };
		const backend = new WindowsBackend(fakeShim(status, true));
		await expect(backend.openDir(7, "parent")).rejects.toMatchObject({ kind: "not-found" });
		await expect(
			backend.openFile(7, "..", { create: true, exclusive: true }),
		).rejects.toMatchObject({ kind: "bad-request" });
	});

	test("unknown statuses are io, never success", () => {
		const shim = fakeShim({ value: 0xc0000043 | 0 });
		expect(statusKind(shim)).toBe("io");
	});

	test("the shared fake shim carries every fs symbol and records its calls", () => {
		const calls: string[] = [];
		const shim = sharedFakeShim({}, calls);
		const table = shim as unknown as Record<string, unknown>;
		for (const name of Object.keys(fsSymbols)) expect(table[name]).toBeTypeOf("function");
		expect(shim.shim_fs_ready()).toBe(1);
		expect(shim.shim_fs_open_root(Buffer.from("scope\0"))).toBe(200);
		expect(shim.shim_fs_children(200, 0, new Uint16Array(4), 4, new Int32Array(1))).toBe(0);
		expect(calls).toEqual(["fs_ready", "fs_root:scope", "fs_children:200:0"]);
	});
});
