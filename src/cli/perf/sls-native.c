// Scratch-only Space probe scaffold. Compiled by bun:ffi cc() in sls-native.ts.
//
// Private SkyLight, resolved with dlopen so no SDK header and no link flag is
// needed. `SLSMoveWindowsToManagedSpace` is the whole point: it places a window
// on a Space that is not current and never sets the current Space.
// `SLSManagedDisplaySetCurrentSpace` is deliberately not named anywhere in this
// file, so no probe built on it can take the human's screen.
//
// The rule that decides a target is per display, never machine-wide: a machine
// with two displays shows two Spaces at once, and `SLSGetActiveSpace` answers for
// only one of them, so it is not resolved here at all. `sls_space_in_use` is the
// read a target must fail.
//
// Every CoreFoundation object is created and freed here, so nothing but a number
// or a pointer crosses bun:ffi.
typedef void *obj_t;
extern obj_t objc_msgSend(void *self, void *sel, ...);
extern obj_t sel_registerName(const char *name);
extern obj_t __CFStringMakeConstantString(const char *cstr);
extern void *dlopen(const char *path, int mode);
extern void *dlsym(void *handle, const char *name);
extern void *CFArrayGetValueAtIndex(void *array, long index);
extern long CFArrayGetCount(void *array);
extern void *CFDictionaryGetValue(void *dict, const void *key);
extern int CFNumberGetValue(void *number, int type, void *value);
extern void *CFNumberCreate(void *allocator, int type, const void *value);
extern void *CFArrayCreate(void *allocator, const void **values, long count, const void *callbacks);
extern void CFRelease(void *value);
extern const void *kCFTypeArrayCallBacks;

#define SLS_SINT64 4 // kCFNumberSInt64Type, and the type CGWindowNumber arrives as
#define SLS_ALL_SPACES 7

static void *sls_framework;

static int sls_open(void) {
	if (sls_framework) return 1;
	sls_framework =
	    dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/Versions/A/SkyLight", 1);
	if (!sls_framework)
		sls_framework = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", 1);
	return sls_framework ? 1 : 0;
}

static void *sls(const char *name) {
	if (!sls_open()) return 0;
	return dlsym(sls_framework, name);
}

// SkyLight takes the connection every CGS call uses; a zero connection means the
// same thing to it, so this is an optimisation and never a requirement.
static int sls_connection(void) {
	int (*fn)(void) = (int (*)(void))sls("_CGSDefaultConnection");
	return fn ? fn() : 0;
}

/** 1 when every function a probe sends resolved, so a row can say unreachable. */
int sls_available(void) {
	return sls("SLSCopyManagedDisplaySpaces") && sls("SLSMoveWindowsToManagedSpace") &&
	               sls("SLSCopySpacesForWindows")
	           ? 1
	           : 0;
}


/** One CFArray of the managed display dictionaries, or 0. Freed by every caller. */
static void *sls_displays(void) {
	void *(*spaces)(int) = (void *(*)(int))sls("SLSCopyManagedDisplaySpaces");
	return spaces ? spaces(sls_connection()) : 0;
}

/** A display's own `Spaces` array, or 0. */
static void *sls_spaces_of(void *display) {
	if (!display) return 0;
	return CFDictionaryGetValue(display, __CFStringMakeConstantString("Spaces"));
}

/** One dictionary's `id64` as a Space id; -1 when the shape is not what it claims. */
static long long sls_id64(void *dict) {
	if (!dict) return -1;
	void *id64 = CFDictionaryGetValue(dict, __CFStringMakeConstantString("id64"));
	unsigned long long id = 0;
	if (!id64 || !CFNumberGetValue(id64, SLS_SINT64, &id)) return -1;
	return (long long)id;
}

/** How many managed displays SkyLight lists; 0 when it did not answer. */
int sls_display_count(void) {
	void *displays = sls_displays();
	if (!displays) return 0;
	int count = (int)CFArrayGetCount(displays);
	CFRelease(displays);
	return count;
}

/**
 * The Space ONE display is currently showing, read from that display's own
 * `Current Space`. -1 for a bad index or an unanswered read.
 */
long long sls_display_current_space(int index) {
	if (index < 0) return -1;
	void *displays = sls_displays();
	if (!displays) return -1;
	long long found = -1;
	if (CFArrayGetCount(displays) > index) {
		void *display = CFArrayGetValueAtIndex(displays, index);
		if (display)
			found = sls_id64(CFDictionaryGetValue(
			    display, __CFStringMakeConstantString("Current Space")));
	}
	CFRelease(displays);
	return found;
}

/** How many Spaces one managed display carries, at the same index `sls_display_current_space` reads. */
int sls_display_space_count(int index) {
	if (index < 0) return -1;
	void *displays = sls_displays();
	if (!displays) return -1;
	int count = -1;
	if (CFArrayGetCount(displays) > index) {
		void *list = sls_spaces_of(CFArrayGetValueAtIndex(displays, index));
		if (list) count = (int)CFArrayGetCount(list);
	}
	CFRelease(displays);
	return count;
}


/** The id of the space at (display, index within that display); -1 out of range. */
long long sls_display_space_id(int display, int index) {
	if (display < 0 || index < 0) return -1;
	void *displays = sls_displays();
	if (!displays) return -1;
	long long found = -1;
	if (CFArrayGetCount(displays) > display) {
		void *list = sls_spaces_of(CFArrayGetValueAtIndex(displays, display));
		if (list && CFArrayGetCount(list) > index)
			found = sls_id64(CFArrayGetValueAtIndex(list, index));
	}
	CFRelease(displays);
	return found;
}

/**
 * 1 when ANY managed display is currently showing `space`, 0 when none is, -1 when
 * the display list could not be read. This is the only safe "is it visible" test:
 * a target is usable exactly when this answers 0.
 */
int sls_space_in_use(unsigned long long space) {
	if (!space) return 1;
	void *displays = sls_displays();
	if (!displays) return -1;
	int in_use = 0;
	long count = CFArrayGetCount(displays);
	for (long d = 0; d < count && !in_use; d += 1) {
		void *display = CFArrayGetValueAtIndex(displays, d);
		void *current =
		    display ? CFDictionaryGetValue(display, __CFStringMakeConstantString("Current Space"))
		            : 0;
		if (current && (unsigned long long)sls_id64(current) == space) in_use = 1;
	}
	CFRelease(displays);
	return in_use;
}
