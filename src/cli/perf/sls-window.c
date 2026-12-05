// Second part of the Space probe scaffold, after `sls-native.c`: the window's own
// Space, the move, and the `CGWindowList` baseline. Concatenated into one
// compilation unit by `sls-native.ts`, so the SkyLight handle and the CoreFoundation
// externs the previous part declares are in scope and none is repeated.
//
// `SLSMoveWindowsToManagedSpace` places a window on a Space that is not current and
// never sets the current Space. `SLSManagedDisplaySetCurrentSpace` is not named
// anywhere in either part, so no probe built on this file can take the screen.

// `CGWindowListCopyWindowInfo` lives in CoreGraphics, loaded on first use.
static void *sls_core_graphics;

/**
 * Whether `CGWindowListCopyWindowInfo` lists this window, matching on window number.
 * `on_screen_only` asks optionOnScreenOnly, which is the hard guard before a
 * measurement: a probe window a display is showing must never be measured.
 */
static int sls_cg_lookup(obj_t win, int on_screen_only, const char *number_key) {
	if (!win) return -1;
	if (!sls_core_graphics)
		sls_core_graphics =
		    dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", 1);
	void *(*list)(unsigned int, unsigned int) =
	    (void *(*)(unsigned int, unsigned int))(sls_core_graphics
	                                               ? dlsym(sls_core_graphics,
	                                                       "CGWindowListCopyWindowInfo")
	                                               : 0);
	if (!list) return -1;
	long long want =
	    ((long long (*)(void *, void *))objc_msgSend)(win, sel_registerName("windowNumber"));
	// kCGWindowListOptionOnScreenOnly is 1, kCGWindowListOptionAll is 0.
	void *info = list(on_screen_only ? 1u : 0u, 0);
	if (!info) return -1;
	int listed = 0;
	long count = CFArrayGetCount(info);
	for (long i = 0; i < count && !listed; i += 1) {
		void *entry = CFArrayGetValueAtIndex(info, i);
		void *number = entry ? CFDictionaryGetValue(entry, __CFStringMakeConstantString(number_key))
		                      : 0;
		unsigned long long value = 0;
		if (number && CFNumberGetValue(number, SLS_SINT64, &value) && (long long)value == want)
			listed = 1;
	}
	CFRelease(info);
	return listed;
}

/** This window's id as the one-element CFArray SkyLight takes; freed by the caller. */
static void *sls_window_ids(obj_t win) {
	long long number =
	    ((long long (*)(void *, void *))objc_msgSend)(win, sel_registerName("windowNumber"));
	void *one = CFNumberCreate(0, SLS_SINT64, &number);
	if (!one) return 0;
	const void *values[1];
	values[0] = one;
	void *array = CFArrayCreate(0, values, 1, kCFTypeArrayCallBacks);
	CFRelease(one);
	return array;
}

/** The Space holding this window, or 0 when SkyLight lists it in none. */
unsigned long long sls_window_space(obj_t win) {
	if (!win) return 0;
	void *(*for_windows)(int, int, void *) =
	    (void *(*)(int, int, void *))sls("SLSCopySpacesForWindows");
	if (!for_windows) return 0;
	void *ids = sls_window_ids(win);
	if (!ids) return 0;
	void *spaces = for_windows(sls_connection(), SLS_ALL_SPACES, ids);
	CFRelease(ids);
	if (!spaces) return 0;
	unsigned long long found = 0;
	if (CFArrayGetCount(spaces) > 0) {
		void *first = CFArrayGetValueAtIndex(spaces, 0);
		unsigned long long id = 0;
		if (first && CFNumberGetValue(first, SLS_SINT64, &id)) found = id;
	}
	CFRelease(spaces);
	return found;
}

/**
 * Move this window to `space` without touching the current Space. 1 when the call
 * was sent; the caller re-reads `sls_window_space` to prove the window moved.
 */
int sls_move_window(obj_t win, unsigned long long space) {
	void (*move)(int, void *, unsigned long long) =
	    (void (*)(int, void *, unsigned long long))sls("SLSMoveWindowsToManagedSpace");
	if (!move || !win || !space) return 0;
	void *ids = sls_window_ids(win);
	if (!ids) return 0;
	move(sls_connection(), ids, space);
	CFRelease(ids);
	return 1;
}

/** 1 when `CGWindowListCopyWindowInfo` lists the window; `onScreenOnly` restricts it to what a display shows. */
int sls_cg_listed_on_screen(obj_t win) {
	return sls_cg_lookup(win, 1, "kCGWindowNumber");
}

/** 1 when `CGWindowListCopyWindowInfo(optionAll)` still lists the window, 0 when not, -1 unresolved. */
int sls_cg_listed(obj_t win) {
	return sls_cg_lookup(win, 0, "kCGWindowNumber");
}

/**
 * How many windows SkyLight maps into `space`, counted over every window
 * `CGWindowList` knows. `SLSCopySpacesForWindows` answers a window's Spaces, so
 * the direction has to be inverted here: a Space holding no window is the one a
 * probe prefers, because nothing of the owner's is behind it.
 */
int sls_space_window_count(unsigned long long space) {
	if (!space) return -1;
	void *(*for_windows)(int, int, void *) =
	    (void *(*)(int, int, void *))sls("SLSCopySpacesForWindows");
	if (!for_windows) return -1;
	if (!sls_core_graphics)
		sls_core_graphics =
		    dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", 1);
	void *(*list)(unsigned int, unsigned int) =
	    (void *(*)(unsigned int, unsigned int))(sls_core_graphics
	                                               ? dlsym(sls_core_graphics,
	                                                       "CGWindowListCopyWindowInfo")
	                                               : 0);
	if (!list) return -1;
	void *info = list(0, 0); // kCGWindowListOptionAll, kCGNullWindowID
	if (!info) return -1;
	int total = 0;
	long count = CFArrayGetCount(info);
	for (long i = 0; i < count; i += 1) {
		void *entry = CFArrayGetValueAtIndex(info, i);
		void *number =
		    entry ? CFDictionaryGetValue(entry, __CFStringMakeConstantString("kCGWindowNumber")) : 0;
		unsigned long long id = 0;
		if (!number || !CFNumberGetValue(number, SLS_SINT64, &id)) continue;
		long long number_value = (long long)id;
		void *one = CFNumberCreate(0, SLS_SINT64, &number_value);
		if (!one) continue;
		const void *values[1];
		values[0] = one;
		void *ids = CFArrayCreate(0, values, 1, kCFTypeArrayCallBacks);
		CFRelease(one);
		if (!ids) continue;
		void *spaces = for_windows(sls_connection(), SLS_ALL_SPACES, ids);
		CFRelease(ids);
		if (!spaces) continue;
		long n = CFArrayGetCount(spaces);
		for (long s = 0; s < n; s += 1) {
			unsigned long long found = 0;
			void *at = CFArrayGetValueAtIndex(spaces, s);
			if (at && CFNumberGetValue(at, SLS_SINT64, &found) && found == space) total += 1;
		}
		CFRelease(spaces);
	}
	CFRelease(info);
	return total;
}

// ScreenCaptureKit is not sent from here on purpose: its entry points are
// block-based (`+[SCShareableContent getShareableContent…completionHandler:]`),
// and a block literal whose invoke reads a bun:ffi callback is a second ABI to
// prove before the render question can be asked. The parent session measured that
// ScreenCaptureKit sees an off-Space window, so a row reports that baseline
// beside this probe's own `CGWindowList` read instead.
