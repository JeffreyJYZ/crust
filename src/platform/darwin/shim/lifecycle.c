// --- lifecycle callbacks on the same app delegate --------------------------
// Concatenated after shim/95_deeplink.c into one translation unit, so these IMPs
// attach to the CrustDeepLinkDelegate class that part creates — no second object
// and no second delegate on NSApplication. `dl_has` comes from that part.
// Each callback only records a bit; nothing blocking or throwing runs on the
// AppKit thread. `applicationShouldTerminate:` returns NSTerminateCancel: the JS
// watcher drains the bit and drives `app.quit()` itself. NSTerminateLater used to
// spin an AppKit run loop that starved the JS timer owing the reply (`app-watch.ts`
// polls at 250 ms), so ⌘Q and Dock Quit hung with no window. The JS quit emits
// before-quit/will-quit and calls `-terminate:` again with `crust_lifecycle_terminating`
// set, which answers NSTerminateNow. A throwing listener is named and never blocks.

extern void *objc_msgSend(void *self, void *sel, ...);
extern void *objc_getClass(const char *name);
extern void *sel_registerName(const char *name);
extern int class_addMethod(void *cls, void *sel, void *imp, const char *types);

// One bit per event, so a run loop ticking faster than JS can coalesce repeats.
#define CRUST_LC_ACTIVATE 1
#define CRUST_LC_BEFORE_QUIT 2
#define CRUST_LC_WILL_QUIT 4
#define CRUST_LC_REOPEN 8
static int crust_lifecycle_events = 0;
// Set by `crust_lifecycle_immediate`: this process is already quitting on its own terms, so the
// second `-terminate:` from `platform.quit()` answers NSTerminateNow instead of another cancel.
static int crust_lifecycle_terminating = 0;

static void lc_activate(void *self, void *cmd, void *note) {
	(void)self;
	(void)cmd;
	(void)note;
	crust_lifecycle_events |= CRUST_LC_ACTIVATE;
}

static unsigned long lc_should_terminate(void *self, void *cmd, void *sender) {
	(void)self;
	(void)cmd;
	(void)sender;
	// The JS quit calls `-terminate:` a second time; let that one through so AppKit finishes.
	if (crust_lifecycle_terminating) return 1; // NSTerminateNow
	crust_lifecycle_events |= CRUST_LC_BEFORE_QUIT;
	// Cancel here, never defer. NSTerminateLater parks AppKit in a nested run loop that does not run
	// the JS timer which owns the reply, so a quit with no window hung forever. JS drains the bit and
	// runs `app.quit()`, which emits before-quit/will-quit and terminates with the flag above set.
	return 0; // NSTerminateCancel
}

static void lc_will_terminate(void *self, void *cmd, void *note) {
	(void)self;
	(void)cmd;
	(void)note;
	crust_lifecycle_events |= CRUST_LC_WILL_QUIT;
}

static signed char lc_should_reopen(void *self, void *cmd, void *sender, signed char visible) {
	(void)self;
	(void)cmd;
	(void)sender;
	(void)visible;
	crust_lifecycle_events |= CRUST_LC_REOPEN;
	return 1; // YES — handle a Dock click even with no visible window
}

/** Add the four lifecycle methods to a delegate class; 1 on success. */
int crust_lifecycle_add_methods(void *cls) {
	if (!cls) return 0;
	return class_addMethod(cls, sel_registerName("applicationDidBecomeActive:"),
	                       (void *)lc_activate, "v@:@") &&
	       class_addMethod(cls, sel_registerName("applicationShouldTerminate:"),
	                       (void *)lc_should_terminate, "Q@:@") &&
	       class_addMethod(cls, sel_registerName("applicationWillTerminate:"),
	                       (void *)lc_will_terminate, "v@:@") &&
	       class_addMethod(cls, sel_registerName("applicationShouldHandleReopen:hasVisibleWindows:"),
	                       (void *)lc_should_reopen, "c@:@c")
	    ? 1
	    : 0;
}

// Drain the recorded bits and clear them. Returning an int keeps the FFI
// surface a plain number; the JS adapter maps each bit to an AppEvent name.
int crust_lifecycle_take(void) {
	int events = crust_lifecycle_events;
	crust_lifecycle_events = 0;
	return events;
}

// Mark that this process is quitting on its own terms, so a later `applicationShouldTerminate:`
// answers NSTerminateNow instead of deferring to a JS watcher that is already shutting down.
void crust_lifecycle_immediate(void) { crust_lifecycle_terminating = 1; }

// Kept for ABI compatibility with callers that still offer a settle. Termination is no longer
// deferred, so there is nothing to answer: JS drives `app.quit()` from the drained bit instead.
// Never send a terminate reply here — with no pending deferral it can end the app before a
// `before-quit` listener has run.
int crust_lifecycle_settle(void) { return 0; }
