// --- what a surface's events are registered through, and what they record -----
// The second half of `58_browser_events.c`, and the same translation unit: the handler objects and
// the URL slots are statics that part declares, so they are read here rather than copied. Split out
// only so neither file passes the line cap.
//
// `shim_utf8_fits` is defined beside the readbacks because a URL that does not fit is refused rather
// than cut, so the event recorder in the other part asks before it stores anything.

static int shim_add_event(void *web, int slot, void *handler, shim_i64 *token) {
	void **vt = shim_object_vtbl(web);
	if (!vt || !shim_slot_ok(vt, slot)) return -1;
	return ((int (*)(void *, void *, shim_i64 *))vt[slot])(web, handler, token);
}

// The two navigation events, registered once per surface after its controller exists. They outlive the
// surface only in the sense that WebView2 drops them with the controller; `shim_surface_release` calls
// this again for the next surface that lands on the same slot.
int shim_webview_watch(int handle) {
	void *web = shim_surface_web(handle);
	shim_i64 token = 0;
	if (!web || handle < 0 || handle >= SHIM_MAX_SURFACES) return 0;
	if (shim_surface_flag(handle, 0)) return 1;
	browser_handler_init(&g_nav_start[handle], handle, 1, 0);
	browser_handler_init(&g_nav_done[handle], handle, 0, 0);
	if (shim_add_event(web, SHIM_SLOT_WEBVIEW_ADD_NAV_STARTING, &g_nav_start[handle], &token) < 0)
		return 0;
	if (shim_add_event(web, SHIM_SLOT_WEBVIEW_ADD_NAV_COMPLETED, &g_nav_done[handle], &token) < 0)
		return 0;
	shim_surface_set_flag(handle, 0, 1);
	return 1;
}

// Refuse every new window this surface asks for, reporting its URL instead.
int shim_webview_refuse_popups(int handle) {
	void *web = shim_surface_web(handle);
	shim_i64 token = 0;
	if (!web || handle < 0 || handle >= SHIM_MAX_SURFACES) return 0;
	if (shim_surface_flag(handle, 1)) return 1;
	browser_handler_init(&g_popup_handlers[handle], handle, 0, 1);
	if (shim_add_event(web, SHIM_SLOT_WEBVIEW_ADD_NEW_WINDOW, &g_popup_handlers[handle], &token) < 0)
		return 0;
	shim_surface_set_flag(handle, 1, 1);
	return 1;
}

void shim_browser_set_sink(void *sink) { g_popup_sink = sink; }

int shim_browser_popups(void) { return g_popups; }

// 1 when the UTF-8 form of `src` fits `cap` including its terminator; 0 when it would be cut.
// `shim_utf8` clamps a long string, and for a URL a clamp is a different host, so a caller that must
// not lose bytes asks this first and refuses rather than storing a prefix.
static int shim_utf8_fits(const shim_wchar *src, int srclen, char *dst, int cap) {
	int need;
	(void)dst;
	(void)cap;
	if (!src || srclen < 0) return 0;
	if (!shim_win32_load() || !WideCharToMultiByte) return 0;
	need = WideCharToMultiByte(65001u, 0u, src, srclen, 0, 0, 0, 0);
	if (need <= 0) return 0;
	return need < cap;
}

// Copy one slot into the caller and answer the full length. **A buffer too small is left empty**, not
// filled with a cut prefix: for a URL a truncation names a different host, so a caller that ignored
// the length must not be able to decide on it. -1 is reserved for a URL the shim refused to store.
static int shim_url_copy(char *dst, int cap, const char *src, int overlong) {
	int length = 0;
	int i;
	if (!dst || cap <= 0) return 0;
	if (overlong) {
		dst[0] = 0;
		return -1;
	}
	while (src[length]) length++;
	if (length > cap - 1) {
		dst[0] = 0;
		return length;
	}
	for (i = 0; i < length; i++) dst[i] = src[i];
	dst[length] = 0;
	return length;
}

// `handle` names the surface whose event is being read: -1 answers the slot the last sink call
// carried, which is the only slot a single-surface page ever has.
int shim_browser_popup_url(int handle, char *dst, int cap) {
	int slot = handle >= 0 && handle < SHIM_POPUP_SLOTS ? handle : g_popup_slot;
	return shim_url_copy(dst, cap, g_popup[slot], g_popup_overlong[slot]);
}

int shim_browser_nav_url(int handle, char *dst, int cap) {
	int slot = handle >= 0 && handle < SHIM_POPUP_SLOTS ? handle : g_popup_slot;
	return shim_url_copy(dst, cap, g_nav_url[slot], g_nav_overlong[slot]);
}
