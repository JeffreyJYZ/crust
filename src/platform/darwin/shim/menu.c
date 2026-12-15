// --- main menu -------------------------------------------------------------
// ⌘Q, ⌘C and ⌘V live on main-menu items, not in the webview: AppKit dispatches a
// key equivalent to its item's action, and the Edit rows keep a nil target so the
// action walks to whichever field or view is first responder. An app with no
// -[NSApp mainMenu] therefore has none of those three shortcuts, that was the
// bug. Every title is built here: a short ASCII NSString is a tagged pointer and
// nothing of that shape may cross bun:ffi. Readback lives in menu-readback.c.

// One NSString, consumed on this side. `+stringWithUTF8String:` aborts Bun, so
// `-initWithBytes:length:encoding:` (4 = UTF8) with an explicit length is the only
// constructor used; length 0 is the empty title a bar entry needs. init hands back
// a +1, recorded so the audit can see every object this builder owns and drops.
static obj_t menu_nsstring(const char *s, long long len) {
	if (!s) return 0;
	obj_t allocd = ((obj_t (*)(void *, void *))objc_msgSend)(objc_getClass("NSString"),
	                                                        sel_registerName("alloc"));
	if (!allocd) return 0;
	obj_t title = ((obj_t (*)(void *, void *, const char *, unsigned long, long long))objc_msgSend)(
	    allocd, sel_registerName("initWithBytes:length:encoding:"), s, (unsigned long)len, 4LL);
	crust_own(title);
	return title;
}

// [obj respondsToSelector:sel], the honest test on an instance, and on a class
// object the only test for a class method. Nothing here is sent on trust: an
// uncaught ObjC exception kills the process with no JavaScript error.
static int menu_has(obj_t obj, const char *selname) {
	if (!obj) return 0;
	return (int)(char)((char (*)(void *, void *, void *))objc_msgSend)(
	    obj, sel_registerName("respondsToSelector:"), sel_registerName(selname));
}

static int menu_has_instance(const char *clsname, const char *selname) {
	void *c = objc_getClass(clsname);
	if (!c) return 0;
	return class_getInstanceMethod(c, sel_registerName(selname)) != 0;
}

// `a` then `b` into C storage: the Quit label is "Quit <app name>", which no
// single string literal can hold.
static void menu_join(char *dst, long cap, const char *a, const char *b) {
	long i = 0;
	while (*a && i < cap - 1) dst[i++] = *a++;
	while (*b && i < cap - 1) dst[i++] = *b++;
	dst[i] = 0;
}

// A submenu. `-initWithTitle:` is the only NSMenu initializer this needs. NSMenu
// copies the title, so our +1 on it ends at construction; the menu's own +1 stays
// until the parent row retains it through setSubmenu:.
static obj_t menu_new(const char *title) {
	if (!menu_has_instance("NSMenu", "initWithTitle:")) return 0;
	obj_t text = menu_nsstring(title, shim_cstr_len(title));
	if (!text) return 0;
	obj_t allocd = ((obj_t (*)(void *, void *))objc_msgSend)(objc_getClass("NSMenu"),
	                                                        sel_registerName("alloc"));
	if (!allocd) {
		crust_release(text);
		return 0;
	}
	obj_t menu = ((obj_t (*)(void *, void *, obj_t))objc_msgSend)(
	    allocd, sel_registerName("initWithTitle:"), text);
	crust_release(text);
	if (!menu) return 0;
	crust_own(menu);
	return menu;
}

// One row, appended to `menu`. A null action and an empty key make a plain item -
// the bar entry that owns a submenu. The target stays nil on every row, which is
// what routes `copy:`/`paste:`/`undo:` to the first responder instead of to crust.
// The row copies its title and key equivalent; `addItem:` retains the row itself.
static obj_t menu_row(obj_t menu, const char *title, const char *action_name, const char *key) {
	if (!menu || !menu_has_instance("NSMenuItem", "initWithTitle:action:keyEquivalent:")) return 0;
	if (!menu_has(menu, "addItem:")) return 0;
	obj_t text = menu_nsstring(title, shim_cstr_len(title));
	obj_t equivalent = menu_nsstring(key, shim_cstr_len(key));
	if (!text || !equivalent) {
		crust_release(text);
		crust_release(equivalent);
		return 0;
	}
	obj_t allocd = ((obj_t (*)(void *, void *))objc_msgSend)(objc_getClass("NSMenuItem"),
	                                                        sel_registerName("alloc"));
	if (!allocd) {
		crust_release(text);
		crust_release(equivalent);
		return 0;
	}
	obj_t action = action_name ? sel_registerName(action_name) : 0;
	obj_t row = ((obj_t (*)(void *, void *, obj_t, obj_t, obj_t))objc_msgSend)(
	    allocd, sel_registerName("initWithTitle:action:keyEquivalent:"), text, action, equivalent);
	crust_release(text);
	crust_release(equivalent);
	if (!row) return 0;
	crust_own(row);
	((void (*)(void *, void *, obj_t))objc_msgSend)(menu, sel_registerName("addItem:"), row);
	crust_release(row);
	return row;
}

// A real separator: an actionless item would render as a disabled row instead.
static int menu_separator(obj_t menu) {
	obj_t cls = objc_getClass("NSMenuItem");
	if (!menu_has(menu, "addItem:") || !menu_has(cls, "separatorItem")) return 0;
	obj_t row = ((obj_t (*)(void *, void *))objc_msgSend)(cls, sel_registerName("separatorItem"));
	if (!row) return 0;
	((void (*)(void *, void *, obj_t))objc_msgSend)(menu, sel_registerName("addItem:"), row);
	return 1;
}

// Give a bar entry the submenu it drops down. The row retains the submenu.
static int menu_attach(obj_t entry, obj_t submenu) {
	if (!menu_has(entry, "setSubmenu:")) return 0;
	((void (*)(void *, void *, obj_t))objc_msgSend)(entry, sel_registerName("setSubmenu:"), submenu);
	return 1;
}

// --- install ---------------------------------------------------------------

// Defined in menu-readback.c, joined after this part; the install needs the verdict.
int shim_menu_ready(void);

int shim_menu_install(const char *app_name) { shim_startup_set(SHIM_MARK_MENU_INSTALL_ENTERED);
	if (!app_name || !app_name[0]) return 0;
	obj_t app = ((obj_t (*)(void *, void *))objc_msgSend)(objc_getClass("NSApplication"),
	                                                     sel_registerName("sharedApplication"));
	if (!menu_has(app, "setMainMenu:")) return 0;

	obj_t main_menu = menu_new("");
	obj_t app_menu = menu_new(app_name);
	obj_t edit_menu = menu_new("Edit");
	if (!main_menu || !app_menu || !edit_menu) goto fail;

	// The app menu: its bar title is the app's own name, the way a nib builds it,
	// and Quit is the one item that must always be there.
	char quit_label[192];
	menu_join(quit_label, (long)sizeof(quit_label), "Quit ", app_name);
	obj_t app_entry = menu_row(main_menu, app_name, 0, "");
	obj_t quit = menu_row(app_menu, quit_label, "terminate:", "q");
	obj_t edit_entry = menu_row(main_menu, "Edit", 0, "");
	if (!app_entry || !quit || !edit_entry) goto fail;
	if (!menu_attach(app_entry, app_menu) || !menu_attach(edit_entry, edit_menu)) goto fail;
	// The parent rows retain both submenus, so our +1 on each ends here even on a
	// later failure: fail releases only the original +1, never AppKit's retain.
	crust_release(app_menu);
	crust_release(edit_menu);

	// The Edit menu: what makes ⌘C/⌘V reach the focused field or webview. `Z` for
	// Redo is Shift+⌘Z, a capital key equivalent is how AppKit spells the modifier.
	if (!menu_row(edit_menu, "Undo", "undo:", "z") ||
	    !menu_row(edit_menu, "Redo", "redo:", "Z") || !menu_separator(edit_menu) ||
	    !menu_row(edit_menu, "Cut", "cut:", "x") ||
	    !menu_row(edit_menu, "Copy", "copy:", "c") ||
	    !menu_row(edit_menu, "Paste", "paste:", "v") ||
	    !menu_row(edit_menu, "Select All", "selectAll:", "a")) {
		crust_release(main_menu);
		return 0;
	}

	((void (*)(void *, void *, obj_t))objc_msgSend)(app, sel_registerName("setMainMenu:"),
	                                                main_menu);
	// AppKit retains the root once installed; our +1 ends here.
	crust_release(main_menu);
	int ready = shim_menu_ready(); shim_startup_set(SHIM_MARK_MENU_INSTALLED); return ready;
fail:
	crust_release(main_menu);
	crust_release(app_menu);
	crust_release(edit_menu);
	return 0;
}
