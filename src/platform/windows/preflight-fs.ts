/**
 * The handle-relative filesystem entry points, kept apart from `preflight.ts` so that file stays
 * under the 200-line cap without dropping an entry or a comment. `preflight.ts` spreads these into
 * `PREFLIGHT` in the same order the shim binds them; the source and symbol checks read that one
 * table, so the contract is unchanged.
 */

/** `[module, symbol, what breaks without it]`, in the order `12_win32.c` binds them. */
export const FS_ENTRIES: ReadonlyArray<readonly [string, string, string]> = [
	// The handle-relative filesystem backend. Scoped writes, removes and renames fail closed without
	// these; there is deliberately no path-based fallback to fall back to.
	["kernel32.dll", "CreateFileW", "a scoped fs cannot open its verified root directory"],
	[
		"kernel32.dll",
		"GetFileInformationByHandle",
		"a verified handle has no volume or file index to compare",
	],
	["kernel32.dll", "CloseHandle", "every verified handle leaks"],
	["ntdll.dll", "NtCreateFile", "no component can be opened relative to a verified parent"],
	["ntdll.dll", "NtWriteFile", "a scoped write cannot put bytes on a verified handle"],
	["ntdll.dll", "NtQueryDirectoryFile", "a scoped recursive remove cannot list a directory"],
	["ntdll.dll", "NtSetInformationFile", "a scoped delete, truncate or rename cannot be issued"],
	["kernel32.dll", "GetProcessHeap", "wide path and rename buffers have no allocator"],
	["kernel32.dll", "HeapAlloc", "the wide path and rename buffers cannot be allocated"],
	["kernel32.dll", "HeapFree", "every allocated conversion buffer leaks"],
];
