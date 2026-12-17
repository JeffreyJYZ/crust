// --- resolving the entry points the notification area uses ------------------
// The second half of `60_notify_tray.c`, and the same translation unit: it binds the pointers that
// part declares, and `61_notify.c` and `62_tray.c` then call them. Split out only so neither file
// passes the line cap, and placed between them for the same reason the declarations come first.

// The later parts: the window procedure and the icon `61_notify.c` builds, the menu `62_tray.c` opens,
// and the worker thread `62b_tray_thread.c` runs the modal popup on.
shim_i64 shim_tray_proc(shim_h hwnd, unsigned int msg, shim_u64 wp, shim_i64 lp);
shim_i64 shim_worker_proc(shim_h hwnd, unsigned int msg, shim_u64 wp, shim_i64 lp);
unsigned long shim_worker_main(void *param);
void shim_worker_ensure(void);
void shim_worker_stop(void);

// Private messages between Bun's thread and the tray worker. WM_APP+1 is the shell's tray callback,
// so +2 and +3 cannot collide with it.
#define SHIM_WM_OPEN_MENU (SHIM_WM_APP + 2u)
#define SHIM_WM_STOP (SHIM_WM_APP + 3u)

// `MSG` as Win32 lays it out on x64: hwnd 0, message 8, wParam 16, lParam 24, time 32, pt 36, 48
// bytes with the trailing pad. Only the first four fields are read; `pt` is never used here.
typedef struct {
	shim_h hwnd;
	unsigned int message;
	unsigned int pad0;
	shim_u64 wp;
	shim_i64 lp;
	unsigned int time;
	int pt[2];
} shim_msg;

// Two 64-byte, 8-byte-aligned scratch areas for the CRITICAL_SECTIONs. A `CRITICAL_SECTION` is 40
// bytes on x64 Windows; extra room keeps its alignment from being guessed here. `long long` arrays
// are the alignment guarantee, since no Windows headers are available in this unit.
static long long g_menu_lock[8];
static long long g_click_lock[8];
static int g_lock_ready;
static shim_h g_worker_hwnd;
static int g_worker_live;
// Bumped only when ensure starts a replacement worker. An exiting worker clears the globals only
// while its own token still matches, so a stop during a modal menu cannot erase the next worker.
static int g_worker_token;
static unsigned int g_main_tid;
// Written and read only on the worker thread; a second right-click during a popup is coalesced.
static int g_menu_open;

// The worker calls `TrackPopupMenu` on its own thread; this loop is that thread's queue, never Bun's.
static void (*InitializeCriticalSection)(void *cs);
static void (*EnterCriticalSection)(void *cs);
static void (*LeaveCriticalSection)(void *cs);
static shim_h (*CreateThread)(void *security, unsigned long long stack,
                              unsigned long (*start)(void *param), void *param, unsigned int flags,
                              unsigned int *thread_id);
static int (*CloseHandle)(shim_h handle);
static unsigned int (*GetCurrentThreadId)(void);
static int (*GetMessageW)(void *msg, shim_h hwnd, unsigned int filter_min, unsigned int filter_max);
static shim_i64 (*DispatchMessageW)(const void *msg);
static void (*PostQuitMessage)(int code);
static int (*AttachThreadInput)(unsigned int from, unsigned int to, int attach);

// 1 when every entry point resolved, 0 when one did not, named by `shim_notify_missing`. Asked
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
	SHIM_BIND(user32, RegisterWindowMessageW);
	SHIM_BIND(user32, GetMessageW);
	SHIM_BIND(user32, DispatchMessageW);
	SHIM_BIND(user32, PostQuitMessage);
	SHIM_BIND(user32, AttachThreadInput);
	shim_h kernel32 = LoadLibraryA("kernel32.dll");
	if (!kernel32) {
		shim_copy(g_missing, 64, "kernel32.dll");
		return 0;
	}
	SHIM_BIND(kernel32, InitializeCriticalSection);
	SHIM_BIND(kernel32, EnterCriticalSection);
	SHIM_BIND(kernel32, LeaveCriticalSection);
	SHIM_BIND(kernel32, CreateThread);
	SHIM_BIND(kernel32, CloseHandle);
	SHIM_BIND(kernel32, GetCurrentThreadId);
	shim_h shell32 = LoadLibraryA("shell32.dll");
	if (!shell32) {
		shim_copy(g_missing, 64, "shell32.dll");
		return 0;
	}
	SHIM_BIND(shell32, Shell_NotifyIconW);
	// Explorer broadcasts its registered TaskbarCreated id when it rebuilds the notification area.
	// A 0 is not a load failure: recovery is skipped, the rest of the unit still works.
	g_taskbar_created = RegisterWindowMessageW(SHIM_TASKBAR_CREATED);
	// Only after every pointer resolved: a half-bound lock is worse than none, and the click poll
	// can run before any tray call, so it needs this guard rather than assuming a load happened.
	if (!g_lock_ready) {
		InitializeCriticalSection(g_menu_lock);
		InitializeCriticalSection(g_click_lock);
		g_lock_ready = 1;
	}
	g_state = 1;
	return 1;
}

int shim_notify_ready(void) { return shim_notify_load(); }
