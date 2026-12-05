// Scratch-only Space probe scaffold. Compiled by bun:ffi cc() in sls-native.ts.
//
// Private SkyLight, resolved with dlopen so no SDK header and no link flag is
// needed. `SLSMoveWindowsToManagedSpace` is the whole point: it places a window
// on a Space that is not current and never sets the current Space.
// `SLSManagedDisplaySetCurrentSpace` is deliberately not named anywhere in this
// file, so no probe built on it can take the human's screen.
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
static void *sls_core_graphics;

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
	return sls("SLSCopyManagedDisplaySpaces") && sls("SLSGetActiveSpace") &&
	               sls("SLSMoveWindowsToManagedSpace") && sls("SLSCopySpacesForWindows")
	           ? 1
	           : 0;
}

/** The Space the human is looking at. 0 when SkyLight did not answer. */
unsigned long long sls_active_space(void) {
	unsigned long long (*fn)(int) = (unsigned long long (*)(int))sls("SLSGetActiveSpace");
	return fn ? fn(sls_connection()) : 0;
}

/** One CFArray of the managed display dictionaries, or 0. */
static void *sls_displays(void) {
	void *(*spaces)(int) = (void *(*)(int))sls("SLSCopyManagedDisplaySpaces");
	return spaces ? spaces(sls_connection()) : 0;
}

static void *sls_spaces_of(void *display) {
	if (!display) return 0;
	return CFDictionaryGetValue(display, __CFStringMakeConstantString("Spaces"));
}

/** How many Spaces every managed display carries in total; the probe's index bound. */
int sls_space_count(void) {
	void *displays = sls_displays();
	if (!displays) return 0;
	int total = 0;
	long count = CFArrayGetCount(displays);
	for (long d = 0; d < count; d += 1) {
		void *list = sls_spaces_of(CFArrayGetValueAtIndex(displays, d));
		if (list) total += (int)CFArrayGetCount(list);
	}
	CFRelease(displays);
	return total;
}

/** The n-th Space id across the managed displays, in display order; -1 past the end. */
long long sls_space_id(int index) {
	if (index < 0) return -1;
	void *displays = sls_displays();
	if (!displays) return -1;
	long long found = -1;
	int at = 0;
	long count = CFArrayGetCount(displays);
	for (long d = 0; d < count && found < 0; d += 1) {
		void *list = sls_spaces_of(CFArrayGetValueAtIndex(displays, d));
		if (!list) continue;
		long n = CFArrayGetCount(list);
		for (long s = 0; s < n; s += 1) {
			if (at != index) {
				at += 1;
				continue;
			}
			void *id64 = CFDictionaryGetValue(CFArrayGetValueAtIndex(list, s),
			                                  __CFStringMakeConstantString("id64"));
			unsigned long long id = 0;
			if (id64 && CFNumberGetValue(id64, SLS_SINT64, &id)) found = (long long)id;
			break;
		}
	}
	CFRelease(displays);
	return found;
}
