// --- `crust:tray`'s menu and the icon's life ------------------------------
// One translation unit with the two parts above, so the statics there are the same objects here.
//
// The modal menu does NOT run here. `shim_tray_proc` only posts SHIM_WM_OPEN_MENU to the worker
// window; `62b_tray_thread.c` owns `TrackPopupMenu` and its own queue, so one right-click never
// blocks Bun's pump. `TPM_RETURNCMD` still makes the choice one number the adapter polls.

#define SHIM_TRAY_MAX 12
#define SHIM_LABEL_MAX 96
#define SHIM_TPM_RETURNCMD 0x0100u
#define SHIM_TPM_RIGHTBUTTON 0x0002u
#define SHIM_TPM_NONOTIFY 0x0080u
#define SHIM_MF_STRING 0x0000u
#define SHIM_WM_NULL 0x0000u

static char g_labels[SHIM_TRAY_MAX][SHIM_LABEL_MAX];
static int g_label_count;

// The hidden window's procedure. Two messages matter and everything else is DefWindowProcW's.
shim_i64 shim_tray_proc(shim_h hwnd, unsigned int msg, shim_u64 wp, shim_i64 lp) {
	if (g_taskbar_created && msg == g_taskbar_created) {
		// Explorer discarded the icon and will not ask us to re-add it. This procedure runs on the
		// thread that owns g_hwnd and g_added; the worker's modal menu cannot see this broadcast.
		if (g_added && g_hwnd) {
			g_added = 0;
			shim_icon_ensure(); // records its own reason if the re-add is refused
		}
		return 0;
	}
	if (msg == SHIM_WM_TRAY) {
		// Vista and later put the mouse message in the low word of lParam.
		unsigned int mouse = (unsigned int)lp & 0xFFFFu;
		if (mouse == SHIM_WM_RBUTTONUP || mouse == SHIM_WM_LBUTTONUP ||
		    mouse == SHIM_WM_LBUTTONDBLCLK) {
			EnterCriticalSection(g_click_lock);
			shim_h worker = g_worker_hwnd;
			LeaveCriticalSection(g_click_lock);
			// Post, never open: TrackPopupMenu belongs to the worker's thread and queue.
			if (worker) PostMessageW(worker, SHIM_WM_OPEN_MENU, 0, 0);
		}
		return 0;
	}
	if (msg == SHIM_WM_COMMAND) {
		unsigned int id = (unsigned int)wp & 0xFFFFu;
		if (id > 0 && (int)id <= g_label_count) {
			EnterCriticalSection(g_click_lock);
			g_click = (int)id - 1;
			g_click_generation = g_menu_generation;
			LeaveCriticalSection(g_click_lock);
		}
		return 0;
	}
	return DefWindowProcW(hwnd, msg, wp, lp);
}

// The UTF-8 width of a lead byte. An invalid lead counts as one byte, which shim_utf16 rejects as
// before; the point is never to hand it the tail of a valid multi-byte character.
static int shim_tray_utf8_width(unsigned char lead) {
	if (lead < 0x80u) return 1;
	if ((lead & 0xE0u) == 0xC0u) return 2;
	if ((lead & 0xF0u) == 0xE0u) return 3;
	if ((lead & 0xF8u) == 0xF0u) return 4;
	return 1;
}

// The labels, one per line, in the order the plugin sent them. An empty list detaches the menu.
int shim_tray_menu(const char *joined, int count) {
	if (!shim_notify_load()) return 0;
	shim_worker_ensure();
	// The worker may be snapshotting labels for a menu that is still open. One lock around the whole
	// replacement, generation included, keeps it from reading half a new menu.
	EnterCriticalSection(g_menu_lock);
	// Every stored menu is a new generation, the empty detach included. A click still pending from
	// the old menu must not resolve against the rows of this one.
	g_menu_generation++;
	g_label_count = 0;
	if (!joined || count <= 0) {
		LeaveCriticalSection(g_menu_lock);
		return 1;
	}
	int index = 0;
	int i = 0;
	while (joined[i] && index < SHIM_TRAY_MAX) {
		int n = 0;
		while (joined[i] && joined[i] != '\n' && n < SHIM_LABEL_MAX - 1) {
			g_labels[index][n++] = joined[i++];
		}
		// A caller outside the plugin can still hand us an over-long label. Keep only whole
		// characters so shim_utf16 never rejects a row that was cut inside a code point.
		int whole = 0;
		while (whole < n) {
			int width = shim_tray_utf8_width((unsigned char)g_labels[index][whole]);
			if (whole + width > n) break;
			whole += width;
		}
		n = whole;
		g_labels[index][n] = 0;
		while (joined[i] && joined[i] != '\n') i++; // skip what did not fit, whole characters only
		if (joined[i] == '\n') i++;
		index++;
	}
	g_label_count = index;
	LeaveCriticalSection(g_menu_lock);
	return 1;
}

// The hover text, which is the only place a notification-area icon can carry text at all.
int shim_tray_tooltip(const char *text) {
	if (!shim_notify_load() || !shim_icon_ensure()) return 0;
	shim_nid nid;
	shim_zero(&nid, sizeof(nid));
	nid.cbSize = (unsigned int)sizeof(nid);
	nid.hWnd = g_hwnd;
	nid.uID = SHIM_TRAY_ID;
	nid.uFlags = SHIM_NIF_TIP;
	if (shim_utf16(text, nid.szTip, 128) < 0) {
		shim_reason_set("the tooltip did not convert to UTF-16 (MultiByteToWideChar)");
		return 0;
	}
	shim_copy(g_tip, 128, text);
	if (!Shell_NotifyIconW(SHIM_NIM_MODIFY, &nid)) {
		shim_reason_set("Shell_NotifyIconW(NIM_MODIFY, NIF_TIP) returned FALSE");
		return 0;
	}
	shim_reason_set("the tooltip is set");
	return 1;
}

int shim_tray_show(void) {
	if (!shim_notify_load()) return 0;
	shim_worker_ensure();
	return shim_icon_ensure();
}

// `NIM_DELETE` removes the icon; the hidden window stays, so a later `show` is one call.
int shim_tray_hide(void) {
	if (!shim_notify_load()) return 0;
	if (!g_added) return 1;
	shim_nid nid;
	shim_zero(&nid, sizeof(nid));
	nid.cbSize = (unsigned int)sizeof(nid);
	nid.hWnd = g_hwnd;
	nid.uID = SHIM_TRAY_ID;
	if (!Shell_NotifyIconW(SHIM_NIM_DELETE, &nid)) {
		shim_reason_set("Shell_NotifyIconW(NIM_DELETE) returned FALSE");
		return 0;
	}
	g_added = 0;
	return 1;
}

// The icon and the window both go: after this the adapter holds nothing, and a `show` builds again.
int shim_tray_destroy(void) {
	if (!shim_notify_load()) return 0;
	// Posts the worker's stop message and returns. A menu that is up keeps its own queue alive, so
	// no wait here can stall Bun's thread, and the worker closes its own window on the way out.
	shim_worker_stop();
	int ok = shim_tray_hide();
	if (g_hwnd) {
		// Only a destroyed window is gone. On failure keep the handle for a later retry and keep
		// g_added with it: an icon cannot outlive its window, but a failed destroy has not ended it.
		if (DestroyWindow(g_hwnd)) {
			g_hwnd = 0;
			g_added = 0;
		} else {
			shim_reason_set("DestroyWindow(g_hwnd) returned FALSE");
			ok = 0;
		}
	}
	EnterCriticalSection(g_menu_lock);
	g_label_count = 0;
	// The adapter restarts its generation only on an applied destroy. Leave this one behind on a
	// refusal, or a later show's clicks would carry numbers the adapter can never match.
	if (ok) g_menu_generation = 0;
	LeaveCriticalSection(g_menu_lock);
	EnterCriticalSection(g_click_lock);
	g_click = -1;
	g_click_generation = -1;
	LeaveCriticalSection(g_click_lock);
	return ok;
}
