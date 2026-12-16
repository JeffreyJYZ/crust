// --- the dedicated tray UI thread -------------------------------------------
// `TrackPopupMenu` runs a modal loop on the calling thread. On Bun's thread that loop stops the pump,
// the bridge and every page timer for as long as the menu is up. This part owns a separate thread,
// window and queue instead; the main window procedure only posts SHIM_WM_OPEN_MENU here.

static void shim_worker_open_menu(void);

shim_i64 shim_worker_proc(shim_h hwnd, unsigned int msg, shim_u64 wp, shim_i64 lp) {
	// Stop is handled before any identity gate: a worker whose window was replaced still has to
	// leave its queue, or a modal menu would keep the old thread alive for the whole process.
	if (msg == SHIM_WM_STOP) {
		PostQuitMessage(0);
		return 0;
	}
	if (msg == SHIM_WM_OPEN_MENU) {
		// A window handle identifies this worker, and no token can be shared across two workers.
		// Once a replacement owns g_worker_hwnd, the old worker's messages cannot open a popup.
		// This gate stays inside the private branch: CreateWindowExW sends WM_NCCREATE before
		// g_worker_hwnd is assigned, and gating that message would make creation fail.
		EnterCriticalSection(g_click_lock);
		shim_h owner = g_worker_hwnd;
		LeaveCriticalSection(g_click_lock);
		if (hwnd != owner) return 0;
		// TrackPopupMenu's own modal loop dispatches a second right-click back to this procedure.
		// One popup at a time: the second post is coalesced, never opened as a nested menu.
		if (!g_menu_open) shim_worker_open_menu();
		return 0;
	}
	return DefWindowProcW(hwnd, msg, wp, lp);
}

static void shim_worker_open_menu(void) {
	// stop clears the owner under this lock, so snapshot it before the modal call. A null owner means
	// teardown already happened; opening a menu against it would have nowhere to dismiss.
	EnterCriticalSection(g_click_lock);
	shim_h owner = g_worker_hwnd;
	LeaveCriticalSection(g_click_lock);
	if (!owner) return;
	// Snapshot under the menu lock: setMenu on Bun's thread may replace labels while the popup is up.
	EnterCriticalSection(g_menu_lock);
	int count = g_label_count;
	int gen = g_menu_generation;
	char snap[SHIM_TRAY_MAX][SHIM_LABEL_MAX];
	for (int i = 0; i < count; i++) shim_copy(snap[i], SHIM_LABEL_MAX, g_labels[i]);
	LeaveCriticalSection(g_menu_lock);
	if (count <= 0) {
		shim_reason_set("tray.setMenu has not stored a menu, so there is nothing to show");
		return;
	}
	shim_h menu = CreatePopupMenu();
	if (!menu) {
		shim_reason_set("CreatePopupMenu returned NULL");
		return;
	}
	// AppendMenuW copies the text into the menu, so the stack snapshot can die after this loop.
	shim_wchar text[SHIM_LABEL_MAX];
	for (int i = 0; i < count; i++) {
		if (shim_utf16(snap[i], text, SHIM_LABEL_MAX) < 0) continue;
		AppendMenuW(menu, SHIM_MF_STRING, (unsigned long long)(i + 1), text);
	}
	int point[2];
	point[0] = 0;
	point[1] = 0;
	GetCursorPos(point);
	// The owner is the worker's own window, so dismissal and the WM_NULL workaround stay on the
	// thread that tracks the menu. Windows only lets a foreground thread set the foreground window,
	// and the right-click happened on Bun's thread, so share its input queue for this one call.
	// Nothing waits on Bun's thread while TrackPopupMenu below is modal.
	unsigned int worker_tid = GetCurrentThreadId();
	int attached = AttachThreadInput(g_main_tid, worker_tid, 1);
	SetForegroundWindow(owner);
	if (attached) AttachThreadInput(g_main_tid, worker_tid, 0);
	g_menu_open = 1;
	int chosen = (int)TrackPopupMenu(
	    menu, SHIM_TPM_RETURNCMD | SHIM_TPM_RIGHTBUTTON | SHIM_TPM_NONOTIFY, point[0], point[1], 0,
	    owner, 0);
	g_menu_open = 0;
	PostMessageW(owner, SHIM_WM_NULL, 0, 0);
	DestroyMenu(menu);
	if (chosen > 0 && chosen <= count) {
		// `gen` is the menu that was shown, not a replacement from a concurrent setMenu. Publishing
		// it with the index under one lock keeps a stale pair from indexing the new menu's rows.
		EnterCriticalSection(g_click_lock);
		// A destroy or a replacement during the modal menu cleared or swapped the owner. Re-read it
		// under the same lock: only the worker still owning g_worker_hwnd may publish a click.
		shim_h current = g_worker_hwnd;
		if (g_worker_live && current == owner) {
			g_click = chosen - 1;
			g_click_generation = gen;
		}
		LeaveCriticalSection(g_click_lock);
	}
}

unsigned long shim_worker_main(void *param) {
	// The token travels as the thread parameter so a slow starter cannot read a replacement's token.
	int token = (int)(unsigned long long)param;
	shim_wchar cls[32];
	shim_wchar title[1];
	shim_wndclass wc;
	if (shim_utf16("CrustTrayWorker", cls, 32) < 0) return 1;
	title[0] = 0;
	shim_zero(&wc, sizeof(wc));
	wc.cbSize = (unsigned int)sizeof(wc);
	wc.lpfnWndProc = (void *)shim_worker_proc;
	wc.hInstance = GetModuleHandleW(0);
	wc.lpszClassName = cls;
	RegisterClassExW(&wc);
	shim_h hwnd = CreateWindowExW(0u, cls, title, 0u, 0, 0, 0, 0, 0, 0, wc.hInstance, 0);
	if (!hwnd) {
		EnterCriticalSection(g_click_lock);
		if (g_worker_token == token) g_worker_live = 0;
		LeaveCriticalSection(g_click_lock);
		shim_reason_set("the tray worker window could not be created (CreateWindowExW)");
		return 1;
	}
	EnterCriticalSection(g_click_lock);
	int owns = g_worker_token == token;
	if (owns) g_worker_hwnd = hwnd;
	LeaveCriticalSection(g_click_lock);
	if (!owns) {
		// A replacement was started before this one got scheduled. Close only our own window.
		DestroyWindow(hwnd);
		return 0;
	}
	shim_msg msg;
	while (GetMessageW(&msg, 0, 0, 0) > 0) DispatchMessageW(&msg);
	DestroyWindow(hwnd);
	EnterCriticalSection(g_click_lock);
	if (g_worker_token == token) {
		g_worker_hwnd = 0;
		g_worker_live = 0;
	}
	LeaveCriticalSection(g_click_lock);
	return 0;
}

void shim_worker_ensure(void) {
	if (!shim_notify_load()) return;
	EnterCriticalSection(g_click_lock);
	int live = g_worker_live;
	LeaveCriticalSection(g_click_lock);
	if (live) return;
	g_main_tid = GetCurrentThreadId();
	EnterCriticalSection(g_click_lock);
	int token = ++g_worker_token;
	g_worker_live = 1;
	LeaveCriticalSection(g_click_lock);
	shim_h thread = CreateThread(
	    0, 0, shim_worker_main, (void *)(unsigned long long)token, 0, 0);
	if (!thread) {
		EnterCriticalSection(g_click_lock);
		if (g_worker_token == token) g_worker_live = 0;
		LeaveCriticalSection(g_click_lock);
		shim_reason_set("the tray worker thread could not be created (CreateThread)");
		return;
	}
	// The thread runs until shim_worker_stop, and no join exists here, so its handle is not kept.
	CloseHandle(thread);
}

void shim_worker_stop(void) {
	EnterCriticalSection(g_click_lock);
	shim_h hwnd = g_worker_hwnd;
	g_worker_hwnd = 0;
	g_worker_live = 0;
	LeaveCriticalSection(g_click_lock);
	// Post and return: a modal menu keeps the worker's queue alive, and nothing joins here, so
	// tray.destroy never stalls Bun's thread while a menu is open.
	if (hwnd) PostMessageW(hwnd, SHIM_WM_STOP, 0, 0);
}
