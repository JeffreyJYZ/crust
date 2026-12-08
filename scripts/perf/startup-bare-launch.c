// --- launch-finishing floor arm ---------------------------------------------
// Concatenated after startup-bare.c into the same TinyCC unit by
// startup-bare-native.ts, so it reads that file's declarations, bare_string and
// bare_window. It adds what every real app has already done when it raises its
// first window, and what the old floor skipped: -finishLaunching and a main menu,
// in crust's own order (src/platform/darwin/appkit.ts: finish, bar, raise), plus
// the readbacks that prove the first frame was drawn under them.

static obj_t bare_menu_new(const char *title) {
	obj_t allocated = ((obj_t (*)(void *, void *))objc_msgSend)(
	    objc_getClass("NSMenu"), sel_registerName("alloc"));
	return ((obj_t (*)(void *, void *, obj_t))objc_msgSend)(
	    allocated, sel_registerName("initWithTitle:"), bare_string(title));
}

// One row appended to `menu`; a null action and empty key make the bar entry that
// owns a submenu, and a nil target routes copy:/paste: to the first responder.
static obj_t bare_menu_row(obj_t menu, const char *title, const char *action, const char *key) {
	obj_t allocated = ((obj_t (*)(void *, void *))objc_msgSend)(
	    objc_getClass("NSMenuItem"), sel_registerName("alloc"));
	obj_t row = ((obj_t (*)(void *, void *, obj_t, obj_t, obj_t))objc_msgSend)(allocated,
	    sel_registerName("initWithTitle:action:keyEquivalent:"), bare_string(title),
	    action ? sel_registerName(action) : (obj_t)0, bare_string(key));
	((void (*)(void *, void *, obj_t))objc_msgSend)(menu, sel_registerName("addItem:"), row);
	return row;
}

/**
 * The rest of a real launch: -finishLaunching, then the bar, then the caller's
 * raise. Called from bare_create on flag 32, after the window exists and before
 * orderFront:, exactly where crust finishes its own launch.
 */
void bare_finish_launch(void) {
	obj_t app = ((obj_t (*)(void *, void *))objc_msgSend)(
	    objc_getClass("NSApplication"), sel_registerName("sharedApplication"));
	((void (*)(void *, void *))objc_msgSend)(app, sel_registerName("finishLaunching"));
	obj_t main_menu = bare_menu_new("");
	obj_t app_menu = bare_menu_new("bare");
	obj_t edit_menu = bare_menu_new("Edit");
	obj_t app_entry = bare_menu_row(main_menu, "bare", 0, "");
	bare_menu_row(app_menu, "Quit bare", "terminate:", "q");
	obj_t edit_entry = bare_menu_row(main_menu, "Edit", 0, "");
	bare_menu_row(edit_menu, "Copy", "copy:", "c");
	bare_menu_row(edit_menu, "Paste", "paste:", "v");
	((void (*)(void *, void *, obj_t))objc_msgSend)(app_entry, sel_registerName("setSubmenu:"),
	    app_menu);
	((void (*)(void *, void *, obj_t))objc_msgSend)(edit_entry, sel_registerName("setSubmenu:"),
	    edit_menu);
	((void (*)(void *, void *, obj_t))objc_msgSend)(app, sel_registerName("setMainMenu:"),
	    main_menu);
}

/** Top-level items of the live main menu, or -1 when no bar is installed. */
int bare_menu_items(void) {
	obj_t app = ((obj_t (*)(void *, void *))objc_msgSend)(
	    objc_getClass("NSApplication"), sel_registerName("sharedApplication"));
	obj_t menu = ((obj_t (*)(void *, void *))objc_msgSend)(app, sel_registerName("mainMenu"));
	if (!menu) return -1;
	return (int)((long long (*)(void *, void *))objc_msgSend)(menu,
	    sel_registerName("numberOfItems"));
}

/** The window as a number, so the first-show capture unit can read its pixels. */
unsigned long bare_window_handle(void) {
	return (unsigned long)bare_window;
}
