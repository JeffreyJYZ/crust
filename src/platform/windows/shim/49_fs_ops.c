// --- handle-relative filesystem: delete, rename and directory enumeration ---
// The leaf is never addressed by path. Disposition and rename are issued on a child opened from the
// verified parent handle, and enumeration reads the verified directory handle, so a swap of any
// ancestor after approval cannot redirect a completed mutation. Every handle closes on every path.

#define SHIM_FS_FULL_DIR_INFO 2
#define SHIM_FS_RENAME_INFO 10

// This part follows `49_fs_core.c` in the one compilation unit, so its statics and helpers are in
// scope here without a second declaration, and no `extern` import reaches the compiled shim.

/** Delete and rename need DELETE access on the child; `-1` leaves the file/dir option unset. */
int shim_fs_open_delete(shim_h root, const char *name, int wantDir, shim_h *out) {
	unsigned int options = wantDir < 0 ? 0 :
		(wantDir ? SHIM_FS_DIRECTORY_FILE : SHIM_FS_NON_DIRECTORY_FILE);
	return shim_fs_child(
		root, name, SHIM_FS_READ_ATTRIBUTES | SHIM_FS_WRITE_DATA | SHIM_FS_DELETE |
			SHIM_FS_SYNCHRONIZE,
		SHIM_FS_OPEN, options, out);
}

// FILE_FULL_DIR_INFORMATION on x64: attributes at 56, name at 68, no child open needed.
typedef struct {
	unsigned int next;
	unsigned int index;
	shim_u64 creation;
	shim_u64 access;
	shim_u64 write;
	shim_u64 change;
	shim_u64 eof;
	shim_u64 allocation;
	unsigned int attrs;
	unsigned int nameLength;
	unsigned int eaSize;
	shim_wchar name[1];
} shim_fs_full_dir;

// FILE_RENAME_INFO on x64: ReplaceIfExists, RootDirectory, FileNameLength, FileName[].
typedef struct {
	unsigned char replace;
	shim_h root;
	unsigned int length;
	shim_wchar name[1];
} shim_fs_rename_info;

int shim_fs_unlink(shim_h root, const char *name, int directory) {
	shim_h child;
	unsigned char disposition = 1;
	shim_fs_iosb iosb;
	int result;
	if (!shim_fs_open_delete(root, name, directory, &child)) return 0;
	iosb.status = 0;
	iosb.info = 0;
	result = NtSetInformationFile(
		child, &iosb, &disposition, sizeof(disposition), SHIM_FS_DISPOSITION_INFO);
	g_fs_status = (unsigned int)result;
	if (result < 0) {
		shim_fs_close(child);
		return 0;
	}
	shim_fs_close(child);
	return 1;
}

int shim_fs_rename(shim_h fromRoot, const char *fromName, shim_h toRoot, const char *toName) {
	unsigned char *storage;
	shim_fs_rename_info *info;
	shim_h child;
	shim_fs_iosb iosb;
	shim_wchar wide[1024];
	int result;
	int n;
	if (!shim_fs_open_delete(fromRoot, fromName, -1, &child)) return 0;
	storage = HeapAlloc(GetProcessHeap(), 0, sizeof(shim_fs_rename_info) + 1024 * sizeof(shim_wchar));
	if (!storage) {
		shim_fs_close(child);
		shim_fs_fail(SHIM_FS_STATUS_BAD);
		return 0;
	}
	info = (shim_fs_rename_info *)storage;
	n = shim_utf16(toName, wide, 1024);
	if (n <= 0) {
		HeapFree(GetProcessHeap(), 0, storage);
		shim_fs_close(child);
		shim_fs_fail(SHIM_FS_STATUS_BAD);
		return 0;
	}
	info->replace = 1;
	info->root = toRoot;
	info->length = (unsigned short)(n * 2);
	for (int i = 0; i < n; i++) info->name[i] = wide[i];
	iosb.status = 0;
	iosb.info = 0;
	result = NtSetInformationFile(
		child, &iosb, info,
		(unsigned int)((unsigned char *)info->name - (unsigned char *)info) + info->length,
		SHIM_FS_RENAME_INFO);
	g_fs_status = (unsigned int)result;
	HeapFree(GetProcessHeap(), 0, storage);
	shim_fs_close(child);
	return result >= 0 ? 1 : 0;
}

/**
 * One entry by index. Every call restarts the query: O(n^2) for a recursive delete of a small
 * tree, but no iterator state lives on a handle that a caller could close too early. `-1` is a
 * failed query, `0` an index past the last entry, `1` a name written into `nameOut`.
 */
int shim_fs_children(shim_h dir, int index, shim_wchar *nameOut, int cap, int *kindOut) {
	static unsigned char buffer[16384];
	shim_fs_full_dir *entry;
	shim_fs_iosb iosb;
	int status;
	int seen = 0;
	if (!shim_win32_load() || !dir || !nameOut || !kindOut || cap < 2 || index < 0)
		return shim_fs_fail(SHIM_FS_STATUS_BAD);
	iosb.status = 0;
	iosb.info = 0;
	status = NtQueryDirectoryFile(
		dir, 0, 0, 0, &iosb, buffer, sizeof(buffer), SHIM_FS_FULL_DIR_INFO, 0, 0, 1);
	g_fs_status = (unsigned int)status;
	if (status < 0) return -1;
	entry = (shim_fs_full_dir *)buffer;
	for (;;) {
		int chars = entry->nameLength / 2;
		int dot = chars == 1 && entry->name[0] == '.';
		int dotdot = chars == 2 && entry->name[0] == '.' && entry->name[1] == '.';
		if (!dot && !dotdot) {
			if (seen == index) {
				int n = chars < cap - 1 ? chars : cap - 1;
				for (int i = 0; i < n; i++) nameOut[i] = entry->name[i];
				nameOut[n] = 0;
				*kindOut = (entry->attrs & SHIM_FS_FILE_DIRECTORY) ? 1 :
					((entry->attrs & SHIM_FS_FILE_REPARSE) ? 2 : 0);
				return 1;
			}
			seen++;
		}
		if (!entry->next) break;
		entry = (shim_fs_full_dir *)((unsigned char *)entry + entry->next);
	}
	return 0;
}

int shim_fs_mkdir(shim_h root, const char *name) {
	shim_h dir;
	if (!shim_fs_child(root, name, SHIM_FS_READ_ATTRIBUTES | SHIM_FS_SYNCHRONIZE, SHIM_FS_CREATE,
	                   SHIM_FS_DIRECTORY_FILE, &dir))
		return 0;
	shim_fs_close(dir);
	return 1;
}

/** out[0] volume serial, out[1] index high, out[2] index low, out[3] attributes. */
int shim_fs_identity(shim_h handle, unsigned int *out) {
	shim_fs_by_handle info;
	if (!out || !shim_fs_info(handle, &info)) return 0;
	out[0] = info.volume;
	out[1] = info.indexHigh;
	out[2] = info.indexLow;
	out[3] = info.attrs;
	return 1;
}

int shim_fs_write(shim_h handle, const void *bytes, int length) {
	shim_fs_iosb iosb;
	if (!shim_win32_load() || !handle || !bytes || length < 0)
		return shim_fs_fail(SHIM_FS_STATUS_BAD);
	iosb.status = 0;
	iosb.info = 0;
	g_fs_status = (unsigned int)NtWriteFile(handle, 0, 0, 0, &iosb, bytes, (unsigned int)length, 0, 0);
	if ((int)g_fs_status < 0) return 0;
	return (int)iosb.info;
}

int shim_fs_truncate(shim_h handle) {
	shim_fs_iosb iosb;
	shim_i64 zero = 0;
	if (!shim_win32_load() || !handle) return shim_fs_fail(SHIM_FS_STATUS_BAD);
	iosb.status = 0;
	iosb.info = 0;
	g_fs_status = (unsigned int)NtSetInformationFile(handle, &iosb, &zero, sizeof(zero),
	                                                 SHIM_FS_EOF_INFO);
	return (int)g_fs_status >= 0;
}

shim_h shim_fs_open_child(shim_h root, const char *name, int wantDir) {
	shim_h dir;
	unsigned int options = wantDir ? SHIM_FS_DIRECTORY_FILE : SHIM_FS_NON_DIRECTORY_FILE;
	if (!shim_fs_child(root, name, SHIM_FS_READ_ATTRIBUTES | SHIM_FS_SYNCHRONIZE |
			SHIM_FS_TRAVERSE | SHIM_FS_LIST_DIRECTORY, SHIM_FS_OPEN, options, &dir))
		return 0;
	return dir;
}

/** The last NTSTATUS (or Win32 error) as a signed 32-bit value; 0 after a successful call. */
int shim_fs_status(void) { return (int)g_fs_status; }

int shim_fs_ready(void) { return shim_win32_ready(); }
