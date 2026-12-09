// crust macOS shim, compiled at launch by bun:ffi's cc().
// Four measured rules (research/cc.md, research/objc.md, `site/app/docs/design/page.mdx`): every objc_msgSend site casts to a FIXED prototype, because the plain varargs form compiles and delivers wrong values with no diagnostic (41 arrived as 1806466472) and nothing but zero-argument sends survives it; no framework headers, since TinyCC cannot reach AppKit or Foundation, so every symbol is a hand-written extern over void *; no struct crosses the export boundary, so CGRect is only built and read here and JS sees scalars and pointers; and nothing builds an NSString from a short string that then leaves C, because a short ASCII NSString is a tagged pointer that cannot survive bun:ffi's number round-trip and `+[NSString stringWithUTF8String:]` aborts Bun outright, strings stay in C via -initWithBytes:length:encoding:.
// Deliberately absent, each a measured crash or a dead path: the title, the string intern table, and every NSString helper that returned an object across the boundary (shim_string, shim_nsstring_from_data, shim_data).

typedef void *obj_t;

extern obj_t objc_msgSend(void *self, void *sel, ...);
extern obj_t objc_getClass(const char *name);
extern obj_t sel_registerName(const char *name);
extern void *class_getInstanceMethod(void *cls, void *sel);
extern void *object_getClass(void *obj);
extern int class_addMethod(void *cls, void *sel, void *imp, const char *types);
extern void *method_setImplementation(void *method, void *imp);
extern const char *class_getName(void *cls);
extern int NSApplicationLoad(void);
extern int CFRunLoopRunInMode(void *mode, double seconds, int returnAfterSourceHandled);
extern void *CFRunLoopGetMain(void);
extern void *CFRunLoopGetCurrent(void);
extern obj_t __CFStringMakeConstantString(const char *cstr);
extern int CFStringGetCString(void *s, char *buf, long size, unsigned int encoding);

// --- runtime handles -------------------------------------------------------

obj_t shim_cls(const char *name) { return objc_getClass(name); }
obj_t shim_sel(const char *name) { return sel_registerName(name); }

obj_t shim_object_class(obj_t obj) { return object_getClass(obj); }

// Class name of an object's class, or of a class object itself.
const char *shim_class_name(obj_t obj) {
	void *c = object_getClass(obj);
	if (!c) return "(null)";
	const char *n = class_getName(c);
	return n ? n : "(null)";
}

const char *shim_name_of_class(void *cls) {
	const char *n = class_getName(cls);
	return n ? n : "(null)";
}

void *shim_instance_method(void *cls, obj_t sel) { return class_getInstanceMethod(cls, sel); }

// Ownership is counted by 00_audit.c, prepended to every audited unit by shim-audit.ts. Use
// crust_own / crust_retain / crust_release there so the audit sees the +1 and its balance; a raw
// objc_msgSend(release) would fix the leak but leave the audit under-counting this unit.

// [obj respondsToSelector:sel], the only existence test that is safe on an
// instance, and the honest one on a class object.
int shim_responds(obj_t obj, obj_t candidate) {
	obj_t s = sel_registerName("respondsToSelector:");
	if (!s) return 0;
	return (int)((char (*)(void *, void *, void *))objc_msgSend)(obj, s, candidate);
}

// --- startup native marks (probe only) ------------------------------------
// Nanosecond stamps from mach_absolute_time, converted with mach_timebase_info
// (125/3 on Apple Silicon, so raw ticks are not nanoseconds). The webview clock
// steps in 1 ms, so page anchors cannot split sub-millisecond install phases;
// these deltas can. Indices, in order, mirrored by NATIVE_MARK_NAMES in
// scripts/perf/startup-app-sample.ts: 0 shimLoaded, 1 appLoadEntered,
// 2 appLoadDone, 3 firstPumpEntered, 4 windowNewEntered, 5 windowCreated,
// 6 webviewConfigDone, 7 webviewCreated, 8 loadRequestEntered,
// 9 loadRequestBuilt, 10 loadRequestIssued, 11 menuInstallEntered,
// 12 menuInstalled, 13 firstFrameReportReceived (set from JS at report
// receipt, the first-paint callback bracket the page anchors already use).
// Span contents, measured by temporary sub-marks since removed (see
// docs/reviews/perf/startup-loadissue/report.md): 8 to 9 is the whole request
// construction in shim_webview_load (NSString, NSURL, NSURLRequest via
// requestWithURL:, so no header assembly and the default cache policy, with
// any token already inside the caller's URL string) and measured 0.026 ms;
// 9 to 10 is solely the -loadRequest: send, selector lookup included, and
// carried the remaining ~26 ms. No production marks live between 9 and 10.
// The main window installs no navigation delegate at startup, so commit and
// document response have no shim bracket to stamp; they stay inside the
// loadRequestIssued to firstFrameReportReceived span, cross-checked against
// the page's millisecond docServedAt anchor in the report.
// Gate: launch env CRUST_STARTUP_PROBE_OCCLUSION=1 plus CRUST_TEST=1, the same
// pair the probe occlusion gate uses. No config key enables this, a normal
// launch carries neither flag, shim_startup_enable re-reads the same pair, and
// disabled means no clock read: one cached flag branch per bracket. Values are
// deltas from the origin (the constructor stamp when it runs, else the first
// bracket), never raw ticks.
extern unsigned long long mach_absolute_time(void);
typedef struct {
	unsigned int numer;
	unsigned int denom;
} shim_startup_timebase_t;
extern int mach_timebase_info(shim_startup_timebase_t *info);
extern char *getenv(const char *name);

#define SHIM_MARK_SHIM_LOADED 0
#define SHIM_MARK_APP_LOAD_ENTERED 1
#define SHIM_MARK_APP_LOAD_DONE 2
#define SHIM_MARK_FIRST_PUMP_ENTERED 3
#define SHIM_MARK_WINDOW_NEW_ENTERED 4
#define SHIM_MARK_WINDOW_CREATED 5
#define SHIM_MARK_WEBVIEW_CONFIG_DONE 6
#define SHIM_MARK_WEBVIEW_CREATED 7
#define SHIM_MARK_LOAD_REQUEST_ENTERED 8
#define SHIM_MARK_LOAD_REQUEST_BUILT 9
#define SHIM_MARK_LOAD_REQUEST_ISSUED 10
#define SHIM_MARK_MENU_INSTALL_ENTERED 11
#define SHIM_MARK_MENU_INSTALLED 12
#define SHIM_MARK_FIRST_FRAME_REPORT 13
#define SHIM_STARTUP_MARK_COUNT 14

static unsigned long long shim_startup_origin_ns = 0;
static unsigned long long shim_startup_marks[SHIM_STARTUP_MARK_COUNT];
static unsigned int shim_startup_seen = 0;
static unsigned long long shim_startup_tb_num = 0;
static unsigned long long shim_startup_tb_den = 1;
static int shim_startup_enabled = -1;

static int shim_startup_gate(void) {
	if (shim_startup_enabled >= 0) return shim_startup_enabled;
	const char *probe = getenv("CRUST_STARTUP_PROBE_OCCLUSION");
	const char *test = getenv("CRUST_TEST");
	shim_startup_enabled =
	    (probe && probe[0] == '1' && !probe[1] && test && test[0] == '1' && !test[1]) ? 1 : 0;
	return shim_startup_enabled;
}

static unsigned long long shim_startup_now_ns(void) {
	if (!shim_startup_tb_num) {
		shim_startup_timebase_t info;
		info.numer = 1;
		info.denom = 1;
		if (mach_timebase_info(&info) == 0 && info.denom) {
			shim_startup_tb_num = info.numer;
			shim_startup_tb_den = info.denom;
		} else {
			shim_startup_tb_num = 1;
			shim_startup_tb_den = 1;
		}
	}
	return (mach_absolute_time() * shim_startup_tb_num) / shim_startup_tb_den;
}

static void shim_startup_set(int index) {
	if (index < 0 || index >= SHIM_STARTUP_MARK_COUNT) return;
	if (!shim_startup_gate()) return;
	unsigned long long now = shim_startup_now_ns();
	if (!shim_startup_origin_ns) shim_startup_origin_ns = now;
	shim_startup_marks[index] = now - shim_startup_origin_ns;
	shim_startup_seen |= 1U << index;
}

static void shim_startup_set_once(int index) {
	if (index < 0 || index >= SHIM_STARTUP_MARK_COUNT) return;
	if (shim_startup_seen & (1U << index)) return;
	shim_startup_set(index);
}

// The clang-built shipped library runs this at dlopen; TinyCC ignores the
// attribute (measured), and there the first bracket sets the origin instead.
__attribute__((constructor)) static void shim_startup_ctor(void) {
	if (!shim_startup_gate()) return;
	shim_startup_origin_ns = shim_startup_now_ns();
	shim_startup_marks[SHIM_MARK_SHIM_LOADED] = 0;
	shim_startup_seen |= 1U << SHIM_MARK_SHIM_LOADED;
}

int shim_startup_marks_enabled(void) { return shim_startup_gate(); }

int shim_startup_enable(void) {
	// A caller cannot turn marks on: the launch-env pair is re-read through the
	// gate, so a normal shipped launch stays inert even if probe code calls this.
	if (!shim_startup_gate()) return 0;
	shim_startup_enabled = 1;
	return 1;
}

long long shim_startup_mark_ns(int index) {
	if (index < 0 || index >= SHIM_STARTUP_MARK_COUNT) return -1;
	if (!(shim_startup_seen & (1U << index))) return -1;
	return (long long)shim_startup_marks[index];
}

long long shim_startup_mark_now(int index) {
	shim_startup_set(index);
	return shim_startup_mark_ns(index);
}

