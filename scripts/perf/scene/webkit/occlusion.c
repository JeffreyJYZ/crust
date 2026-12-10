// Visible-window guard for the scene probe: how much of a rect is not covered by another app's
// normal-layer window. Compiled by bun:ffi cc(), which uses TinyCC here, so it cannot include the
// SDK headers (TargetConditionals.h fails under tcc) and declares the two frameworks by hand, the
// same shape as src/cli/perf/perf-native.c.
typedef void *CFTypeRef;
typedef void *CFArrayRef;
typedef void *CFDictionaryRef;
typedef void *CFStringRef;
typedef void *CFNumberRef;
typedef long CFIndex;

typedef struct {
	double x;
	double y;
	double w;
	double h;
} RECT;

extern CFArrayRef CGWindowListCopyWindowInfo(unsigned int option, unsigned int windowID);
extern CFIndex CFArrayGetCount(CFArrayRef array);
extern const void *CFArrayGetValueAtIndex(CFArrayRef array, CFIndex index);
extern const void *CFDictionaryGetValue(CFDictionaryRef dict, const void *key);
extern CFStringRef CFStringCreateWithCString(void *alloc, const char *cstr, unsigned int encoding);
extern unsigned char CFNumberGetValue(CFNumberRef number, int type, void *value);
extern unsigned char CGRectMakeWithDictionaryRepresentation(const void *dict, RECT *rect);
extern void CFRelease(const void *obj);
extern unsigned int CGMainDisplayID(void);
extern RECT CGDisplayBounds(unsigned int display);
extern int getpid(void);

#define LIST_ON_SCREEN_ONLY 1
#define LIST_EXCLUDE_DESKTOP 16
#define NO_WINDOW 0
#define NUMBER_INT 9
#define NUMBER_DOUBLE 13
#define ENCODING_UTF8 0x08000100
#define MAX_WINDOWS 512
#define GRID 32

static int collect(RECT *out, int max) {
	CFArrayRef list = CGWindowListCopyWindowInfo(
	    LIST_ON_SCREEN_ONLY | LIST_EXCLUDE_DESKTOP, NO_WINDOW);
	if (!list) return -1;
	CFStringRef kLayer = CFStringCreateWithCString(0, "kCGWindowLayer", ENCODING_UTF8);
	CFStringRef kAlpha = CFStringCreateWithCString(0, "kCGWindowAlpha", ENCODING_UTF8);
	CFStringRef kOwner = CFStringCreateWithCString(0, "kCGWindowOwnerPID", ENCODING_UTF8);
	CFStringRef kBounds = CFStringCreateWithCString(0, "kCGWindowBounds", ENCODING_UTF8);
	int self = getpid();
	int found = 0;
	CFIndex count = CFArrayGetCount(list);
	for (CFIndex i = 0; i < count && found < max; i++) {
		CFDictionaryRef win = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
		if (!win) continue;
		CFNumberRef layerRef = (CFNumberRef)CFDictionaryGetValue(win, kLayer);
		CFNumberRef alphaRef = (CFNumberRef)CFDictionaryGetValue(win, kAlpha);
		CFNumberRef ownerRef = (CFNumberRef)CFDictionaryGetValue(win, kOwner);
		CFDictionaryRef boundsRef = (CFDictionaryRef)CFDictionaryGetValue(win, kBounds);
		if (!layerRef || !boundsRef) continue;
		int layer = 0;
		int owner = 0;
		double alpha = 0;
		if (!CFNumberGetValue(layerRef, NUMBER_INT, &layer)) continue;
		if (ownerRef) CFNumberGetValue(ownerRef, NUMBER_INT, &owner);
		if (alphaRef) CFNumberGetValue(alphaRef, NUMBER_DOUBLE, &alpha);
		// Only normal-layer, opaque-enough, other-app windows can cover the probe.
		if (layer != 0 || alpha < 0.05 || owner == self) continue;
		RECT rect;
		if (!CGRectMakeWithDictionaryRepresentation(boundsRef, &rect)) continue;
		out[found].x = rect.x;
		out[found].y = rect.y;
		out[found].w = rect.x + rect.w;
		out[found].h = rect.y + rect.h;
		found++;
	}
	CFRelease(kLayer);
	CFRelease(kAlpha);
	CFRelease(kOwner);
	CFRelease(kBounds);
	CFRelease(list);
	return found;
}

static double uncovered(RECT *windows, int count, double x, double y, double w, double h) {
	if (w <= 0 || h <= 0) return 0;
	int freeSamples = 0;
	int total = 0;
	for (int gy = 0; gy < GRID; gy++) {
		for (int gx = 0; gx < GRID; gx++) {
			double px = x + (gx + 0.5) * w / GRID;
			double py = y + (gy + 0.5) * h / GRID;
			int covered = 0;
			total++;
			for (int i = 0; i < count; i++) {
				if (px >= windows[i].x && px < windows[i].w && py >= windows[i].y &&
				    py < windows[i].h) {
					covered = 1;
					break;
				}
			}
			if (!covered) freeSamples++;
		}
	}
	return (double)freeSamples / (double)total;
}

/** Fraction of the rect (screen points, top-left origin) not covered by another app's window. */
double vision_visible_fraction(double x, double y, double w, double h) {
	RECT windows[MAX_WINDOWS];
	int count = collect(windows, MAX_WINDOWS);
	if (count < 0) return -1;
	return uncovered(windows, count, x, y, w, h);
}

/**
 * The same fraction, but counting only windows listed *above* this process's own normal-layer window,
 * and returning -1 when no such window is on screen. This is the WindowServer's ground truth for
 * "did the window come to the front", which AppKit's `occlusionState` does not give an unbundled
 * process.
 */
double vision_pid_uncovered(int pid, double x, double y, double w, double h) {
	CFArrayRef list = CGWindowListCopyWindowInfo(
	    LIST_ON_SCREEN_ONLY | LIST_EXCLUDE_DESKTOP, NO_WINDOW);
	if (!list) return -1;
	CFStringRef kLayer = CFStringCreateWithCString(0, "kCGWindowLayer", ENCODING_UTF8);
	CFStringRef kAlpha = CFStringCreateWithCString(0, "kCGWindowAlpha", ENCODING_UTF8);
	CFStringRef kOwner = CFStringCreateWithCString(0, "kCGWindowOwnerPID", ENCODING_UTF8);
	CFStringRef kBounds = CFStringCreateWithCString(0, "kCGWindowBounds", ENCODING_UTF8);
	RECT above[MAX_WINDOWS];
	int foundAbove = 0;
	int ownIndex = -1;
	CFIndex count = CFArrayGetCount(list);
	for (CFIndex i = 0; i < count; i++) {
		CFDictionaryRef win = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
		if (!win) continue;
		CFNumberRef layerRef = (CFNumberRef)CFDictionaryGetValue(win, kLayer);
		CFNumberRef ownerRef = (CFNumberRef)CFDictionaryGetValue(win, kOwner);
		int layer = 0;
		int owner = 0;
		if (!layerRef || !CFNumberGetValue(layerRef, NUMBER_INT, &layer)) continue;
		if (ownerRef) CFNumberGetValue(ownerRef, NUMBER_INT, &owner);
		// Our own window is at the floating level in a visible run, so any non-negative layer counts.
		if (owner != pid || layer < 0) continue;
		ownIndex = (int)i;
		break;
	}
	if (ownIndex < 0) {
		// Our window is not on screen at all.
		CFRelease(kLayer);
		CFRelease(kAlpha);
		CFRelease(kOwner);
		CFRelease(kBounds);
		CFRelease(list);
		return -1;
	}
	for (int i = 0; i < ownIndex && foundAbove < MAX_WINDOWS; i++) {
		CFDictionaryRef win = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
		if (!win) continue;
		CFNumberRef layerRef = (CFNumberRef)CFDictionaryGetValue(win, kLayer);
		CFNumberRef alphaRef = (CFNumberRef)CFDictionaryGetValue(win, kAlpha);
		CFNumberRef ownerRef = (CFNumberRef)CFDictionaryGetValue(win, kOwner);
		CFDictionaryRef boundsRef = (CFDictionaryRef)CFDictionaryGetValue(win, kBounds);
		if (!layerRef || !boundsRef) continue;
		int layer = 0;
		int owner = 0;
		double alpha = 0;
		if (!CFNumberGetValue(layerRef, NUMBER_INT, &layer)) continue;
		if (ownerRef) CFNumberGetValue(ownerRef, NUMBER_INT, &owner);
		if (alphaRef) CFNumberGetValue(alphaRef, NUMBER_DOUBLE, &alpha);
		if (layer < 0 || alpha < 0.05 || owner == pid) continue;
		RECT rect;
		if (!CGRectMakeWithDictionaryRepresentation(boundsRef, &rect)) continue;
		above[foundAbove].x = rect.x;
		above[foundAbove].y = rect.y;
		above[foundAbove].w = rect.x + rect.w;
		above[foundAbove].h = rect.y + rect.h;
		foundAbove++;
	}
	CFRelease(kLayer);
	CFRelease(kAlpha);
	CFRelease(kOwner);
	CFRelease(kBounds);
	CFRelease(list);
	return uncovered(above, foundAbove, x, y, w, h);
}

/** Main display bounds in points, written x, y, w, h. Returns 1 on success. */
int vision_display(double *out) {
	RECT rect = CGDisplayBounds(CGMainDisplayID());
	if (rect.w <= 0 || rect.h <= 0) return 0;
	out[0] = rect.x;
	out[1] = rect.y;
	out[2] = rect.w;
	out[3] = rect.h;
	return 1;
}
