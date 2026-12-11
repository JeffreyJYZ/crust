// Window shaping for the visible probe, from inside the app process: centre the window on the main
// screen, float it above other apps, order it front without activating, and report the frame that
// actually landed. Compiled by bun:ffi cc() (TinyCC), so every selector is declared by hand.
typedef void *obj_t;

extern obj_t objc_msgSend(void *self, void *sel, ...);
extern obj_t objc_getClass(const char *name);
extern obj_t sel_registerName(const char *name);
extern unsigned int CGMainDisplayID(void);
extern void *CGDisplayCopyDisplayMode(unsigned int display);
extern double CGDisplayModeGetRefreshRate(void *mode);
extern void CFRelease(const void *obj);

typedef struct {
	double x;
	double y;
	double w;
	double h;
} RECT;

static obj_t send0(obj_t obj, const char *name) {
	return ((obj_t(*)(obj_t, obj_t))objc_msgSend)(obj, sel_registerName(name));
}

/** The app's first window, or 0. */
static obj_t first_window(void) {
	obj_t app = ((obj_t(*)(obj_t, obj_t))objc_msgSend)(
	    objc_getClass("NSApplication"), sel_registerName("sharedApplication"));
	if (!app) return 0;
	obj_t windows = send0(app, "windows");
	if (!windows) return 0;
	unsigned long count =
	    ((unsigned long(*)(obj_t, obj_t))objc_msgSend)(windows, sel_registerName("count"));
	if (count == 0) return 0;
	return ((obj_t(*)(obj_t, obj_t, unsigned long))objc_msgSend)(
	    windows, sel_registerName("objectAtIndex:"), 0UL);
}

/**
 * Centres the first window on the main screen at the floating level and orders it front without
 * activating. A borderless crust window already answers NO to canBecomeKeyWindow and
 * canBecomeMainWindow, so it cannot take key or main status; the level is what keeps it above.
 */
int shape_window(void) {
	obj_t win = first_window();
	if (!win) return 0;
	obj_t screen = ((obj_t(*)(obj_t, obj_t))objc_msgSend)(
	    objc_getClass("NSScreen"), sel_registerName("mainScreen"));
	if (!screen) return 0;
	RECT wf = ((RECT(*)(obj_t, obj_t))objc_msgSend)(win, sel_registerName("frame"));
	RECT sf = ((RECT(*)(obj_t, obj_t))objc_msgSend)(screen, sel_registerName("frame"));
	if (wf.w <= 0 || wf.h <= 0 || sf.w <= 0 || sf.h <= 0) return 0;
	RECT target;
	target.x = sf.x + (sf.w - wf.w) / 2.0;
	target.y = sf.y + (sf.h - wf.h) / 2.0;
	target.w = wf.w;
	target.h = wf.h;
	((void(*)(obj_t, obj_t, RECT, int))objc_msgSend)(
	    win, sel_registerName("setFrame:display:"), target, 0);
	// NSFloatingWindowLevel = 3.
	((void(*)(obj_t, obj_t, long))objc_msgSend)(
	    win, sel_registerName("setLevel:"), 3L);
	((void(*)(obj_t, obj_t))objc_msgSend)(win, sel_registerName("orderFrontRegardless"));
	return 1;
}

/** The window frame that actually landed, in screen points, written x, y, w, h. */
int shape_frame(double *out) {
	obj_t win = first_window();
	if (!win) return 0;
	RECT wf = ((RECT(*)(obj_t, obj_t))objc_msgSend)(win, sel_registerName("frame"));
	out[0] = wf.x;
	out[1] = wf.y;
	out[2] = wf.w;
	out[3] = wf.h;
	return 1;
}

/** Current window level, or -1 when there is no window. */
long shape_level(void) {
	obj_t win = first_window();
	if (!win) return -1;
	return ((long(*)(obj_t, obj_t))objc_msgSend)(win, sel_registerName("level"));
}

/** Main display refresh in Hz from CoreGraphics, or 0 when the mode does not report one. */
double shape_refresh(void) {
	void *mode = CGDisplayCopyDisplayMode(CGMainDisplayID());
	if (!mode) return 0;
	double hz = CGDisplayModeGetRefreshRate(mode);
	CFRelease(mode);
	return hz;
}
