// --- handle-relative filesystem: verified opens, identity, bytes -------------
// Every component is opened from the parent's HANDLE with FILE_OPEN_REPARSE_POINT, so a junction or
// symlink is returned as itself and rejected by the caller instead of being followed. A root path is
// opened once by CreateFileW and checked for the reparse bit; after that no path is re-resolved.
// All structs live on the C stack. Only integers, byte buffers and opaque handles cross bun:ffi.

#define SHIM_FS_BACKUP_SEMANTICS 0x02000000u
// 0x00200000 is both the CreateFileW flag and the NtCreateFile CreateOptions value. Using 0x200
// here meant FILE_NO_EA_KNOWLEDGE, which NtCreateFile refuses with FILE_DIRECTORY_FILE and which
// did not bypass reparse processing at all.
#define SHIM_FS_OPEN_REPARSE_POINT 0x00200000u
#define SHIM_FS_OPEN_EXISTING 3u
#define SHIM_FS_READ_ATTRIBUTES 0x00000080u
// A RootDirectory handle needs FILE_TRAVERSE; enumeration needs FILE_LIST_DIRECTORY on the same fd.
#define SHIM_FS_TRAVERSE 0x00000020u
#define SHIM_FS_LIST_DIRECTORY 0x00000001u
#define SHIM_FS_WRITE_DATA 0x00000002u
#define SHIM_FS_DELETE 0x00010000u
#define SHIM_FS_SYNCHRONIZE 0x00100000u
#define SHIM_FS_SHARE_ALL 0x00000007u
#define SHIM_FS_DIRECTORY_FILE 0x00000001u
#define SHIM_FS_NON_DIRECTORY_FILE 0x00000040u
#define SHIM_FS_OPEN_FOR_BACKUP_INTENT 0x00004000u
#define SHIM_FS_SYNCHRONOUS_IO_NONALERT 0x00000020u
#define SHIM_FS_OPEN 1u
#define SHIM_FS_CREATE 2u
#define SHIM_FS_FILE_DIRECTORY 0x00000010u
#define SHIM_FS_FILE_REPARSE 0x00000400u
// OBJ_CASE_INSENSITIVE: the NT default is a case-sensitive lookup, but Win32 and node:fs on Windows
// are case-insensitive. A relative component has to follow the same rule as the path it replaced.
#define SHIM_FS_OBJ_CASE_INSENSITIVE 0x00000040u
#define SHIM_FS_EOF_INFO 20
#define SHIM_FS_DISPOSITION_INFO 13
#define SHIM_FS_STATUS_BAD 0xC000000Du

typedef struct {
	unsigned short length;
	unsigned short max;
	shim_wchar *buffer;
} shim_fs_str;

// OBJECT_ATTRIBUTES: Length, RootDirectory, ObjectName, Attributes, SecurityDescriptor, QoS.
typedef struct {
	unsigned int length;
	shim_h root;
	shim_fs_str *name;
	unsigned int attrs;
	void *security;
	void *quality;
} shim_fs_object;

// IO_STATUS_BLOCK: NTSTATUS then ULONG_PTR Information, 16 bytes on x64.
typedef struct {
	int status;
	shim_u64 info;
} shim_fs_iosb;

// BY_HANDLE_FILE_INFORMATION: the FILETIMEs are two DWORDs each, so volume lands at 28.
typedef struct {
	unsigned int attrs;
	unsigned int ctime[2];
	unsigned int atime[2];
	unsigned int wtime[2];
	unsigned int volume;
	unsigned int sizeHigh;
	unsigned int sizeLow;
	unsigned int links;
	unsigned int indexHigh;
	unsigned int indexLow;
} shim_fs_by_handle;

static unsigned int g_fs_status;

// Defined here so the identity and reparse checks can release their handle on every error path.
int shim_fs_close(shim_h handle) {
	if (!shim_win32_load() || !handle) return 0;
	return CloseHandle(handle) ? 1 : 0;
}

static int shim_fs_fail(unsigned int status) {
	g_fs_status = status;
	return 0;
}

/** Open one component from a verified root, with no path re-resolution and no link following. */
static int shim_fs_child(shim_h root, const char *name, unsigned int access,
                         unsigned int disposition, unsigned int options, shim_h *out) {
	shim_wchar wide[512];
	shim_fs_str text;
	shim_fs_object attrs;
	shim_fs_iosb iosb;
	int status;
	int n;
	const char *scan;
	if (!out) return shim_fs_fail(SHIM_FS_STATUS_BAD);
	*out = 0;
	if (!shim_win32_load() || !root || !name || !name[0]) return shim_fs_fail(SHIM_FS_STATUS_BAD);
	for (scan = name; *scan; scan++)
		if (*scan == '\\' || *scan == '/') return shim_fs_fail(SHIM_FS_STATUS_BAD);
	if (name[0] == '.' && (!name[1] || (name[1] == '.' && !name[2])))
		return shim_fs_fail(SHIM_FS_STATUS_BAD);
	n = shim_utf16(name, wide, 512);
	if (n <= 0) return shim_fs_fail(SHIM_FS_STATUS_BAD);
	text.length = (unsigned short)(n * 2);
	text.max = (unsigned short)(n * 2 + 2);
	text.buffer = wide;
	attrs.length = sizeof(attrs);
	attrs.root = root;
	attrs.name = &text;
	attrs.attrs = SHIM_FS_OBJ_CASE_INSENSITIVE;
	attrs.security = 0;
	attrs.quality = 0;
	iosb.status = 0;
	iosb.info = 0;
	status = NtCreateFile(
		out, access, &attrs, &iosb, 0, 0, SHIM_FS_SHARE_ALL, disposition,
		options | SHIM_FS_OPEN_REPARSE_POINT | SHIM_FS_OPEN_FOR_BACKUP_INTENT |
			SHIM_FS_SYNCHRONOUS_IO_NONALERT,
		0, 0);
	g_fs_status = (unsigned int)status;
	if (status < 0) {
		*out = 0;
		return 0;
	}
	return 1;
}

/** Read volume serial, file index high/low and attributes from a handle, never from a path. */
static int shim_fs_info(shim_h handle, shim_fs_by_handle *info) {
	if (!shim_win32_load() || !handle || !info) return shim_fs_fail(SHIM_FS_STATUS_BAD);
	if (!GetFileInformationByHandle(handle, info)) {
		g_fs_status = (unsigned int)shim_last_error();
		return 0;
	}
	g_fs_status = 0;
	return 1;
}

/** 1 when the entry is a junction or symlink, 0 when it is not, -1 when it cannot be opened. */
int shim_fs_is_link(shim_h root, const char *name) {
	shim_h child;
	shim_fs_by_handle info;
	if (!shim_fs_child(root, name, SHIM_FS_READ_ATTRIBUTES, SHIM_FS_OPEN, 0, &child)) return -1;
	if (!shim_fs_info(child, &info)) {
		shim_fs_close(child);
		return -1;
	}
	shim_fs_close(child);
	return (info.attrs & SHIM_FS_FILE_REPARSE) ? 1 : 0;
}
/** The one path opens: an already canonical prefix, with reparse points refused rather than followed. */
shim_h shim_fs_open_root(const char *path) {
	shim_wchar *wide;
	shim_fs_by_handle info;
	shim_h root;
	int n;
	if (!shim_win32_load() || !path || !path[0]) {
		shim_fs_fail(SHIM_FS_STATUS_BAD);
		return 0;
	}
	wide = HeapAlloc(GetProcessHeap(), 0, 2048 * sizeof(shim_wchar));
	if (!wide) {
		shim_fs_fail(SHIM_FS_STATUS_BAD);
		return 0;
	}
	n = shim_utf16(path, wide, 2048);
	if (n <= 0) {
		HeapFree(GetProcessHeap(), 0, wide);
		shim_fs_fail(SHIM_FS_STATUS_BAD);
		return 0;
	}
	root = CreateFileW(
		wide, SHIM_FS_READ_ATTRIBUTES | SHIM_FS_SYNCHRONIZE | SHIM_FS_TRAVERSE |
			SHIM_FS_LIST_DIRECTORY, SHIM_FS_SHARE_ALL, 0,
		SHIM_FS_OPEN_EXISTING,
		SHIM_FS_BACKUP_SEMANTICS | SHIM_FS_OPEN_REPARSE_POINT, 0);
	HeapFree(GetProcessHeap(), 0, wide);
	if (!root || root == (shim_h)-1) {
		shim_fs_fail((unsigned int)shim_last_error());
		return 0;
	}
	if (!shim_fs_info(root, &info) || (info.attrs & SHIM_FS_FILE_REPARSE)) {
		shim_fs_close(root);
		shim_fs_fail(SHIM_FS_STATUS_BAD);
		return 0;
	}
	g_fs_status = 0;
	return root;
}

/** `create` selects FILE_CREATE (exclusive) over FILE_OPEN; neither ever truncates on open. */
shim_h shim_fs_open_file(shim_h root, const char *name, int create) {
	shim_h file;
	if (!shim_fs_child(
			root, name, SHIM_FS_READ_ATTRIBUTES | SHIM_FS_WRITE_DATA | SHIM_FS_SYNCHRONIZE,
			create ? SHIM_FS_CREATE : SHIM_FS_OPEN, SHIM_FS_NON_DIRECTORY_FILE, &file))
		return 0;
	return file;
}

