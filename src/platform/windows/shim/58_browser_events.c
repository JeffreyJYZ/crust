// --- what a surface reports back: navigation state and refused windows -----
// WebView2 has no synchronous `IsLoading`, so loading is a flag the surface's own two navigation
// events write. Both policies live in handlers this file builds:
//   - NavigationStarting (1) and NavigationCompleted (0) keep `state.loading` honest.
//   - NewWindowRequested is refused: `put_Handled(TRUE)` means WebView2 creates no second window, and
//     the URL it would have opened is reported to JavaScript so the plugin can hand an allowed one to
//     the system opener.
//
// A handler is a hand-built COM object, and the same rule `30_com.c` follows applies: the vtable is
// filled at run time, never as a static initialiser holding code addresses, because a relocated
// pointer inside the image was the jump to 0xFFFFFFFFFFFFFFFF that cost this layer a year.

typedef struct {
	void **vtbl;
	long refs;
	int handle;
	/** 1 for the navigation-start handler, 0 for navigation-completed, -1 for the popup handler. */
	int loading;
	int popup;
} shim_browser_handler;

#define SHIM_BROWSER_VTBL_SLOTS 4
#define SHIM_POPUP_CAP 2048

static void *g_browser_vtbl[SHIM_BROWSER_VTBL_SLOTS];
static int g_browser_vtbl_bound;

// One sink for the whole process: a rejected new window is reported to the page that owns it, and the
// surface is found from the `ICoreWebView2` the event carried. Held as an opaque pointer, not a typed
// function pointer, so the Win32 pointer scan does not read a JavaScript callback as a DLL entry point
// it must bind; the one call site casts it once.
static void *g_popup_sink;
// **Per surface, and per decision.** The URL used to be one buffer per process, written before the
// sink call and read after the page's decision: a second surface's event in that window made the
// origin check run against the wrong URL, and a cut URL could compare a truncated prefix against a
// different host. Each surface's event now copies into its own slot, the sink answers which slot it
// is deciding, and the readback names that slot, so the value is the one the decision saw.
#define SHIM_POPUP_SLOTS SHIM_MAX_SURFACES
static char g_popup[SHIM_POPUP_SLOTS][SHIM_POPUP_CAP];
static int g_popups;
static char g_nav_url[SHIM_POPUP_SLOTS][SHIM_POPUP_CAP];
static int g_navs;
/** The slot the last sink call carried, so a readback that names no surface still answers that one. */
static int g_popup_slot;
// Per slot, like the URL itself: one surface's over-long URL must not refuse another surface's read.
static int g_popup_overlong[SHIM_POPUP_SLOTS];
static int g_nav_overlong[SHIM_POPUP_SLOTS];

static shim_browser_handler g_nav_start[SHIM_MAX_SURFACES];
static shim_browser_handler g_nav_done[SHIM_MAX_SURFACES];
static shim_browser_handler g_popup_handlers[SHIM_MAX_SURFACES];

// Defined beside the URL readbacks at the end of this part: a URL that does not fit is refused rather
// than cut, so the event recorder asks before it stores anything.
static int shim_utf8_fits(const shim_wchar *src, int srclen, char *dst, int cap);

static shim_i64 browser_qi(void *self, const void *iid, void **out) {
	if (!out) return -2147467261LL; /* E_POINTER */
	(void)iid;
	*out = self;
	((shim_browser_handler *)self)->refs++;
	return 0;
}

static shim_u64 browser_addref(void *self) { return (shim_u64)++((shim_browser_handler *)self)->refs; }

static shim_u64 browser_release(void *self) {
	return (shim_u64)--((shim_browser_handler *)self)->refs;
}

// `action.get_Uri()` into this surface's slot, then `put_Handled(TRUE)`. An argument object whose
// vtable is not what this layer expects is a refusal, not a jump: every slot is checked first.
static void shim_record_popup(void *args, void *web, int handle) {
	void **vt = shim_object_vtbl(args);
	shim_wchar *text = 0;
	int slot = handle >= 0 && handle < SHIM_POPUP_SLOTS ? handle : 0;
	g_popup[slot][0] = 0;
	g_popup_overlong[slot] = 0;
	if (vt && shim_slot_ok(vt, SHIM_SLOT_NEWWINDOW_GET_URI) &&
	    ((int (*)(void *, shim_wchar **))vt[SHIM_SLOT_NEWWINDOW_GET_URI])(args, &text) >= 0 &&
	    text) {
		int length = 0;
		while (text[length]) length++;
		// A URL that does not fit is recorded as over-long and left empty: a cut prefix can name a
		// different host, so the page must refuse rather than compare a truncation.
		if (shim_utf8_fits(text, length, g_popup[slot], SHIM_POPUP_CAP)) {
			shim_utf8(text, length, g_popup[slot], SHIM_POPUP_CAP);
		} else {
			g_popup_overlong[slot] = 1;
		}
		shim_browser_free(text);
	}
	if (vt && shim_slot_ok(vt, SHIM_SLOT_NEWWINDOW_PUT_HANDLED))
		((int (*)(void *, int))vt[SHIM_SLOT_NEWWINDOW_PUT_HANDLED])(args, 1);
	g_popups++;
	g_popup_slot = slot;
	if (g_popup_sink) ((int (*)(int, int, void *))g_popup_sink)(0, g_popups, web);
}

// Record a NavigationStarting target and ask the page; a throwing listener refuses the commit.
static int shim_nav_commit(void *args, void *sender, int handle) {
	void **vt = shim_object_vtbl(args);
	shim_wchar *text = 0;
	int slot = handle >= 0 && handle < SHIM_POPUP_SLOTS ? handle : 0;
	g_nav_url[slot][0] = 0;
	g_nav_overlong[slot] = 0;
	if (vt && shim_slot_ok(vt, SHIM_SLOT_NAV_ARGS_GET_URI) &&
	    ((int (*)(void *, shim_wchar **))vt[SHIM_SLOT_NAV_ARGS_GET_URI])(args, &text) >= 0 &&
	    text) {
		int length = 0;
		while (text[length]) length++;
		if (shim_utf8_fits(text, length, g_nav_url[slot], SHIM_POPUP_CAP)) {
			shim_utf8(text, length, g_nav_url[slot], SHIM_POPUP_CAP);
		} else {
			g_nav_overlong[slot] = 1;
		}
		shim_browser_free(text);
	}
	g_navs++;
	g_popup_slot = slot;
	if (!g_popup_sink) return 1;
	return ((int (*)(int, int, void *))g_popup_sink)(1, g_navs, sender) == 0 ? 0 : 1;
}

// Every handler shares one Invoke: an event handler is called (self, sender, args), so `sender` is the
// ICoreWebView2 that raised it and `args` the event's own object.
static shim_i64 browser_invoke(void *self, void *sender, void *args) {
	shim_browser_handler *handler = (shim_browser_handler *)self;
	if (handler->popup) {
		shim_record_popup(args, sender, handler->handle);
		return 0;
	}
	if (handler->loading == 1 && !shim_nav_commit(args, sender, handler->handle)) {
		void **vt = shim_object_vtbl(args);
		// Cancel leaves the previous URL and never sets loading.
		if (vt && shim_slot_ok(vt, SHIM_SLOT_NAV_ARGS_PUT_CANCEL))
			((int (*)(void *, int))vt[SHIM_SLOT_NAV_ARGS_PUT_CANCEL])(args, 1);
		return 0;
	}
	shim_surface_set_loading(handler->handle, handler->loading);
	return 0;
}

static shim_i64 browser_unsupported(void *self) {
	(void)self;
	return -2147467262LL; /* E_NOINTERFACE */
}

static void browser_vtbl(void) {
	int slot;
	if (g_browser_vtbl_bound) return;
	g_browser_vtbl[0] = (void *)browser_qi;
	g_browser_vtbl[1] = (void *)browser_addref;
	g_browser_vtbl[2] = (void *)browser_release;
	g_browser_vtbl[3] = (void *)browser_invoke;
	for (slot = 4; slot < SHIM_BROWSER_VTBL_SLOTS; slot++)
		g_browser_vtbl[slot] = (void *)browser_unsupported;
	g_browser_vtbl_bound = 1;
}

static void browser_handler_init(shim_browser_handler *handler, int handle, int loading, int popup) {
	browser_vtbl();
	handler->vtbl = g_browser_vtbl;
	handler->refs = 1;
	handler->handle = handle;
	handler->loading = loading;
	handler->popup = popup;
}

// The event registration, the URL readbacks and `shim_utf8_fits` are the rest of this unit in
// `59_browser_urls.c`: same statics, same compilation unit, split only for the line cap.

