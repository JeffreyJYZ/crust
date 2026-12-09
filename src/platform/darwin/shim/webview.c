// --- webview construction -------------------------------------------------
// A webview is built from a WKWebViewConfiguration, never from `[[WKWebView alloc] init]`.
// WebKit copies the configuration when the webview is created, so a `WKURLSchemeHandler`
// registered afterwards never reaches a webview that already exists, measured 2026-11-16: a
// page loaded after `setURLSchemeHandler:forURLScheme:` on its configuration still failed its
// fetch, while the same call on a fresh configuration serves bytes. Which schemes exist is not
// this file's business: whoever owns the handler registers them on the object returned here.

// The frame rect, built on the C stack so no struct crosses bun:ffi. Its own type, because
// `40_window.c` defines `shim_rect` later in the unit and two typedefs of one name collide.
typedef struct {
	double x, y, w, h;
} shim_web_rect;

obj_t shim_webview_configuration(void) {
	obj_t allocated = ((obj_t (*)(void *, void *))objc_msgSend)(
	    objc_getClass("WKWebViewConfiguration"), sel_registerName("alloc"));
	if (!allocated) return 0;
	obj_t config = ((obj_t (*)(void *, void *))objc_msgSend)(allocated, sel_registerName("init"));
	if (config) shim_startup_set(SHIM_MARK_WEBVIEW_CONFIG_DONE);
	return config;
}

// A nil configuration is refused, not defaulted: the webview WebKit builds for itself is
// exactly the one no scheme handler can reach, so a silent fallback would hide the defect.
obj_t shim_webview_new(obj_t configuration, double w, double h) {
	obj_t allocated;
	shim_web_rect frame = {0, 0, w, h};
	if (!configuration) return 0;
	allocated = ((obj_t (*)(void *, void *))objc_msgSend)(objc_getClass("WKWebView"),
	                                                     sel_registerName("alloc"));
	if (!allocated) return 0;
	obj_t web = ((obj_t (*)(void *, void *, shim_web_rect, obj_t))objc_msgSend)(
	    allocated, sel_registerName("initWithFrame:configuration:"), frame, configuration);
	if (web) shim_startup_set(SHIM_MARK_WEBVIEW_CREATED);
	return web;
}

// --- URL chain, entirely inside C -----------------------------------------

long long shim_cstr_len(const char *p) {
	long long n = 0;
	while (p[n]) n++;
	return n;
}

// +URLWithString: copies the text, so the +1 NSString is dropped once, right after that send.
static void web_release(obj_t object) {
	if (object)
		((void (*)(void *, void *))objc_msgSend)(object, sel_registerName("release"));
}

// Loads a URL in a webview without ever handing an object across bun:ffi.
// Returns 1 on success, 0 if any step returned null. Encoding 4 is
// NSUTF8StringEncoding.
int shim_webview_load(obj_t web, const char *url) {
	shim_startup_set(SHIM_MARK_LOAD_REQUEST_ENTERED);
	obj_t allocd = ((obj_t (*)(void *, void *))objc_msgSend)(objc_getClass("NSString"),
	                                                        sel_registerName("alloc"));
	if (!allocd) return 0;
	obj_t nsstr = ((obj_t (*)(void *, void *, const char *, unsigned long,
	                          long long))objc_msgSend)(
	    allocd, sel_registerName("initWithBytes:length:encoding:"), url, (unsigned long)shim_cstr_len(url),
	    4LL);
	if (!nsstr) return 0;
	obj_t nsurl = ((obj_t (*)(void *, void *, obj_t))objc_msgSend)(
	    objc_getClass("NSURL"), sel_registerName("URLWithString:"), nsstr);
	web_release(nsstr);
	if (!nsurl) return 0;
	obj_t req = ((obj_t (*)(void *, void *, obj_t))objc_msgSend)(
	    objc_getClass("NSURLRequest"), sel_registerName("requestWithURL:"), nsurl);
	if (!req) return 0;
	shim_startup_set(SHIM_MARK_LOAD_REQUEST_BUILT);
	((obj_t (*)(void *, void *, obj_t))objc_msgSend)(web, sel_registerName("loadRequest:"), req);
	shim_startup_set(SHIM_MARK_LOAD_REQUEST_ISSUED);
	return 1;
}

// A material sits behind the webview, so WebKit must not paint its own opaque background:
// Butter sets `drawsBackground = NO` for a material window (darwin.m:1240, 2140), and without it
// the webview covers the effect view no matter how the view hierarchy is ordered. `setValue:forKey:`
// keeps the private property out of the FFI boundary; both the number and the key stay in C.
void shim_webview_set_draws_background(obj_t web, int draws) {
	if (!web) return;
	obj_t key = __CFStringMakeConstantString("drawsBackground");
	obj_t number = ((obj_t (*)(void *, void *, char))objc_msgSend)(
	    objc_getClass("NSNumber"), sel_registerName("numberWithBool:"), draws ? 1 : 0);
	if (!key || !number) return;
	((void (*)(void *, void *, obj_t, obj_t))objc_msgSend)(
	    web, sel_registerName("setValue:forKey:"), number, key);
}

// DevTools inspector. The TS caller gates this on CRUST_DEV_INSPECT, which only `crust dev` sets,
// so a built app never carries an inspectable webview. Butter's measured setup (darwin.m:2147-2151)
// sets the private developerExtrasEnabled preference; crust also sends setInspectable: (macOS
// 13.3+) behind respondsToSelector so the right-click Inspect Element menu appears on new macOS
// and older versions keep the preference path. Both keys stay in C, off the FFI boundary.
void shim_webview_enable_devtools(obj_t web) {
	if (!web) return;
	obj_t config = ((obj_t (*)(void *, void *))objc_msgSend)(web, sel_registerName("configuration"));
	if (!config) return;
	obj_t prefs = ((obj_t (*)(void *, void *))objc_msgSend)(config, sel_registerName("preferences"));
	if (!prefs) return;
	obj_t key = __CFStringMakeConstantString("developerExtrasEnabled");
	obj_t number = ((obj_t (*)(void *, void *, char))objc_msgSend)(
	    objc_getClass("NSNumber"), sel_registerName("numberWithBool:"), 1);
	if (key && number)
		((void (*)(void *, void *, obj_t, obj_t))objc_msgSend)(
		    prefs, sel_registerName("setValue:forKey:"), number, key);
	void *inspectable = (void *)sel_registerName("setInspectable:");
	int responds = ((int (*)(void *, void *, void *))objc_msgSend)(
	    web, sel_registerName("respondsToSelector:"), inspectable);
	if (responds)
		((void (*)(void *, void *, int))objc_msgSend)(web, inspectable, 1);
}

// --- Auto Layout ----------------------------------------------------------

// +[NSLayoutConstraint constraintWithItem:attribute:relatedBy:toItem:attribute:multiplier:constant:]
// Seven scalars and objects, no struct. `item` must never be nil (AppKit raises).
obj_t shim_constraint(obj_t item, long long attr, long long rel, obj_t toItem, long long toAttr,
                      double mult, double c) {
	return ((obj_t (*)(void *, void *, void *, long long, long long, void *, long long, double,
	                   double))objc_msgSend)(objc_getClass("NSLayoutConstraint"),
	                                        sel_registerName("constraintWithItem:attribute:"
	                                                         "relatedBy:toItem:attribute:"
	                                                         "multiplier:constant:"),
	                                        item, attr, rel, toItem, toAttr, mult, c);
}

// The four-argument variant, which has no toItem at all, used for width and
// height so that a nil toItem never has to be sent.
obj_t shim_constraint_simple(obj_t item, long long attr, long long rel, double c) {
	return ((obj_t (*)(void *, void *, void *, long long, long long, double))objc_msgSend)(
	    objc_getClass("NSLayoutConstraint"),
	    sel_registerName("constraintWithItem:attribute:relatedBy:constant:"), item, attr, rel, c);
}

// --- struct-valued reads kept entirely inside C ---------------------------

// -[NSView valueForKey:](@"frame") returns an NSValue; -getValue: fills a
// CGRect. Both stay on the C stack: no struct crosses bun:ffi, and no out
// pointer is handed across it either. Callers ask for one component at a time:
// 0 = x, 1 = y, 2 = width, 3 = height.
double shim_frame_num(obj_t view, int component) {
	double nan = 0.0 / 0.0;
	obj_t key = __CFStringMakeConstantString("frame");
	if (!key) return nan;
	obj_t box = ((obj_t (*)(void *, void *, void *))objc_msgSend)(
	    view, sel_registerName("valueForKey:"), key);
	if (!box) return nan;
	double rect[4] = {0, 0, 0, 0};
	((void (*)(void *, void *, void *))objc_msgSend)(box, sel_registerName("getValue:"), rect);
	if (component < 0 || component > 3) return nan;
	return rect[component];
}


// --- first mouse ----------------------------------------------------------
// A window that is not key swallows the first click: AppKit asks the hit view
// `-acceptsFirstMouse:` and, when it answers 0, the click only attempts to make
// the window key. A WKWebView answers 0, so a directly-exec'd process, where
// macOS refuses activation, needs this replaced with an implementation that
// answers 1. The selector is already implemented by NSView, so `class_addMethod`
// would fail; the existing IMP is swapped with `method_setImplementation` so
// every WKWebView in the process inherits the one answer. A class that does not
// implement it at all (a test double, or a future class) gets the method added.
static char first_mouse_imp(void *self, void *cmd) {
	(void)self;
	(void)cmd;
	return 1;
}

int shim_install_accepts_first_mouse(void *cls) {
	void *sel;
	void *method;
	if (!cls) return 0;
	sel = sel_registerName("acceptsFirstMouse:");
	if (!sel) return 0;
	method = class_getInstanceMethod(cls, sel);
	if (method) {
		method_setImplementation(method, (void *)first_mouse_imp);
		return 1;
	}
	return class_addMethod(cls, sel, (void *)first_mouse_imp, "c@:") ? 1 : 0;
}

// Read the answer back, so a test proves the installed IMP rather than the call.
int shim_accepts_first_mouse(void *view) {
	void *sel;
	if (!view) return 0;
	sel = sel_registerName("acceptsFirstMouse:");
	if (!shim_responds(view, sel)) return 0;
	return (int)(char)((char (*)(void *, void *))objc_msgSend)(view, sel);
}
