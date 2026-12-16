// crust macOS notifications, compiled at launch by bun:ffi's cc().
// The shim's four measured rules hold here too (`site/app/docs/design/page.mdx`): every objc_msgSend site casts to a FIXED prototype, since the plain varargs form delivers wrong arguments with no diagnostic; no framework headers, so every symbol is a hand-written extern over void *; no struct crosses bun:ffi, the blocks below being built, kept and consumed on this side; and the title and body cross as NUL-terminated byte buffers, never as objects, because a short ASCII NSString is a tagged pointer and cannot round-trip.
// Two delivery paths, and the status says which ran: `UNUserNotificationCenter` is the real API, entered only when -[NSBundle bundleIdentifier] is non-nil, because `+currentNotificationCenter` aborts with an NSInternalInconsistencyException when the process has no bundle identity and an ObjC exception is a SIGABRT with no JavaScript error, measured here, the class resolves and the identifier is nil, so the fallback is the live path; `NSUserNotificationCenter` is deprecated, still present, the only path an unbundled process can use, and has no authorization call and no delivery report.
//
// Status codes, mirrored by NOTIFICATION_STATUS in notifications.ts:
#define NF_DELIVERED 0 // the OS accepted the notification and reported no error
#define NF_AUTH 1      // authorization pending or denied: nothing was delivered
#define NF_MISSING 2   // a class or selector is absent, or neither path is reachable
#define NF_ERROR 3     // the API answered with an error

#define NF_REASON_BYTES 512
#define NF_SKIP_BYTES 192
#define NF_AUTH_WAIT_MS 1500
#define NF_DELIVER_WAIT_MS 1500

typedef void *obj_t;

extern obj_t objc_msgSend(void *self, void *sel, ...);
extern obj_t objc_getClass(const char *name);
extern obj_t sel_registerName(const char *name);
extern void *class_getInstanceMethod(void *cls, void *sel);
extern int usleep(unsigned int usec);
extern void *malloc(unsigned long size);
extern void free(void *object);

// Completion uses libdispatch semaphores and the lifetime hand-off uses os_unfair_lock. TinyCC has
// no stdatomic and no framework headers here, so every symbol is hand-declared over void *.
#define NF_NS_PER_MS 1000000ULL
#define DISPATCH_TIME_NOW 0ULL
#define DISPATCH_TIME_FOREVER (~0ULL)
extern void *dispatch_semaphore_create(long value);
extern long dispatch_semaphore_wait(void *sema, unsigned long long deadline);
extern long dispatch_semaphore_signal(void *sema);
extern void dispatch_release(void *object);
extern unsigned long long dispatch_time(unsigned long long when, long long delta);
extern void os_unfair_lock_lock(unsigned int *lock);
extern void os_unfair_lock_unlock(unsigned int *lock);

// --- state -----------------------------------------------------------------

static char nf_reason[NF_REASON_BYTES]; // why the last post ended as it did
static char nf_skip[NF_SKIP_BYTES];     // why UNUserNotificationCenter was skipped
static int nf_center;                   // 0 none, 1 UNUserNotificationCenter, 2 the deprecated center
static int nf_counter;                  // request identifier sequence

