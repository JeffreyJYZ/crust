// testing-click.c — post a synthetic left mouse down/up into a webview's own window.
// No cursor moves and no app is activated: the NSEvent is built here and handed to
// -[NSWindow sendEvent:], which hit-tests the window's content view. The answer is a
// scalar, so nothing but a pointer and two doubles cross bun:ffi.
typedef void *obj_t;

extern obj_t objc_msgSend(void *self, void *sel, ...);
extern obj_t objc_getClass(const char *name);
extern obj_t sel_registerName(const char *name);

// NSPoint is two doubles and stays on the C stack.
typedef struct {
	double x, y;
} click_point;

// [obj respondsToSelector:sel] — the only existence test that is safe on an instance.
static int click_has(void *obj, const char *name) {
	if (!obj) return 0;
	return (int)(char)((char (*)(void *, void *, void *))objc_msgSend)(
	    obj, sel_registerName("respondsToSelector:"), sel_registerName(name));
}

// +[NSEvent mouseEventWithType:location:modifierFlags:timestamp:windowNumber:context:
//     eventNumber:clickCount:pressure:]
// The factory returns an autoreleased event, so it is never released here. A nil class
// or a missing selector answers 0, which the caller reports rather than pretending.
static obj_t click_event(long long type, click_point at, long long window_number,
                         long long click_count, double pressure) {
	void *cls = objc_getClass("NSEvent");
	if (!cls) return 0;
	return ((obj_t (*)(void *, void *, long long, click_point, unsigned long long, double,
	                   long long, void *, long long, long long, double))objc_msgSend)(
	    cls,
	    sel_registerName("mouseEventWithType:location:modifierFlags:timestamp:windowNumber:"
	                     "context:eventNumber:clickCount:pressure:"),
	    type, at, 0ULL, 0.0, window_number, 0, 0, click_count, pressure);
}

int crust_click_available(void *web) {
	if (!web) return 0;
	return click_has(web, "window") && click_has(web, "sendEvent:");
}

// Returns the view that hitTest: answers for the point, or 0. The point is in the window's
// bottom-left coordinate system, the same one sendEvent: uses. The class name of the result
// tells which view swallowed the click: the page web view, the surface host, or the surface
// web view.
void *crust_click_hit_test(void *web, double x, double y) {
	void *win;
	void *content;
	click_point at;
	if (!crust_click_available(web)) return 0;
	win = ((void *(*)(void *, void *))objc_msgSend)(web, sel_registerName("window"));
	if (!win) return 0;
	content = ((void *(*)(void *, void *))objc_msgSend)(win, sel_registerName("contentView"));
	if (!content) return 0;
	at.x = x;
	at.y = y;
	return ((void *(*)(void *, void *, click_point))objc_msgSend)(content, sel_registerName("hitTest:"), at);
}

// 1 when the window accepted makeKeyWindow (which does not activate the app), 0 otherwise.
int crust_click_make_key(void *web) {
	void *win;
	if (!crust_click_available(web)) return 0;
	win = ((void *(*)(void *, void *))objc_msgSend)(web, sel_registerName("window"));
	if (!win) return 0;
	((void (*)(void *, void *))objc_msgSend)(win, sel_registerName("makeKeyWindow"));
	return 1;
}

// Whether the window is currently key, before or after makeKeyWindow.
int crust_click_is_key(void *web) {
	void *win;
	if (!crust_click_available(web)) return 0;
	win = ((void *(*)(void *, void *))objc_msgSend)(web, sel_registerName("window"));
	if (!win) return 0;
	return (int)(char)((char (*)(void *, void *))objc_msgSend)(win, sel_registerName("isKeyWindow"));
}

// 1 when both events were posted, 0 when the webview has no window or NSEvent is missing.
int crust_click_post(void *web, double x, double y) {
	void *win;
	long long number;
	obj_t down;
	obj_t up;
	click_point at;
	if (!crust_click_available(web)) return 0;
	win = ((void *(*)(void *, void *))objc_msgSend)(web, sel_registerName("window"));
	if (!win) return 0;
	number = ((long long (*)(void *, void *))objc_msgSend)(win, sel_registerName("windowNumber"));
	at.x = x;
	at.y = y;
	// NSEventTypeLeftMouseDown = 1, NSEventTypeLeftMouseUp = 2. The click count is 1 on
	// both, and the pressure is 1 on the down and 0 on the up, as a real click carries.
	down = click_event(1, at, number, 1, 1.0);
	if (!down) return 0;
	up = click_event(2, at, number, 1, 0.0);
	if (!up) return 0;
	((void (*)(void *, void *, void *))objc_msgSend)(win, sel_registerName("sendEvent:"), down);
	((void (*)(void *, void *, void *))objc_msgSend)(win, sel_registerName("sendEvent:"), up);
	return 1;
}