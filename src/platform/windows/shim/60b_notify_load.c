// --- resolving the entry points the notification area uses ------------------
// The second half of `60_notify_tray.c`, and the same translation unit: it binds the pointers that
// part declares, and `61_notify.c` and `62_tray.c` then call them. Split out only so neither file
// passes the line cap, and placed between them for the same reason the declarations come first.

// The later parts: the window procedure and the icon `61_notify.c` builds, the menu `62_tray.c` opens.
shim_i64 shim_tray_proc(shim_h hwnd, unsigned int msg, shim_u64 wp, shim_i64 lp);
int shim_tray_menu_open(shim_h hwnd);

// 1 when every entry point resolved, 0 when one did not — named by `shim_notify_missing`. Asked
// before any other call, because a null pointer here is a call to address zero, not a bad return.
//
// **Retryable.** `g_state` is latched to 1 only on a full resolve; a failure leaves it 0, so a
// transient `LoadLibraryA` refusal (a sandbox that has not finished starting, a DLL loaded a moment
// later) does not disable notifications, the tray and `shim_tray_destroy` for the whole process.
// Linux's `shim_notify_load` was made resettable for this exact reason; this is the same answer.
int shim_notify_load(void) {
	if (g_state > 0) return 1;
	g_state = 0;
	shim_h user32 = LoadLibraryA("user32.dll");
	if (!user32) {
		shim_copy(g_missing, 64, "user32.dll");
		return 0;
	}
	SHIM_BIND(user32, MultiByteToWideChar);
	SHIM_BIND(user32, GetLastError);
	SHIM_BIND(user32, GetModuleHandleW);
	SHIM_BIND(user32, RegisterClassExW);
	SHIM_BIND(user32, CreateWindowExW);
	SHIM_BIND(user32, DefWindowProcW);
	SHIM_BIND(user32, DestroyWindow);
	SHIM_BIND(user32, LoadIconW);
	SHIM_BIND(user32, CreatePopupMenu);
	SHIM_BIND(user32, AppendMenuW);
	SHIM_BIND(user32, DestroyMenu);
	SHIM_BIND(user32, TrackPopupMenu);
	SHIM_BIND(user32, GetCursorPos);
	SHIM_BIND(user32, SetForegroundWindow);
	SHIM_BIND(user32, PostMessageW);
	shim_h shell32 = LoadLibraryA("shell32.dll");
	if (!shell32) {
		shim_copy(g_missing, 64, "shell32.dll");
		return 0;
	}
	SHIM_BIND(shell32, Shell_NotifyIconW);
	g_state = 1;
	return 1;
}

int shim_notify_ready(void) { return shim_notify_load(); }
