// --- menu api: the build and install commands --------------------------------
// Split at the line cap from 98_menu_prelude.c, which owns the shared statics, the target class
// and the +1 constructors. This part is concatenated after it into the same translation unit.
// Titles and key equivalents are built and consumed here — a short ASCII NSString is a tagged
// pointer and cannot cross bun:ffi — and a selection returns through the prelude's runtime class.

// A new menu on top of the stack. A previous build is balanced here, not abandoned: AppKit keeps
// whatever was installed, and every menu still on the stack is one +1 reference crust owns.
int menu_api_begin(void) {
	for (int i = 0; i < menu_depth; i++) menu_release(menu_stack[i]);
	menu_depth = 0;
	if (!menu_make_target()) return 0;
	obj_t title = menu_nsstring("", 0);
	if (!title) return 0;
	obj_t menu = menu_new_menu(title);
	// NSMenu copies the title; the new menu keeps our +1 until close, install or replace.
	menu_release(title);
	if (!menu) return 0;
	menu_stack[0] = menu;
	menu_depth = 1;
	return 1;
}

// One selectable row: `tag` is the index the click reports.
int menu_api_item(const char *label, long long len, const char *key, long long keylen, int mask,
                  int tag) {
	if (menu_depth < 1) return 0;
	obj_t menu = menu_stack[menu_depth - 1];
	if (!menu || !menu_has("NSMenu", "addItemWithTitle:action:keyEquivalent:")) return 0;
	if (!menu_has("NSMenuItem", "setTarget:") || !menu_has("NSMenuItem", "setTag:")) return 0;
	obj_t title = menu_nsstring(label, len);
	obj_t equivalent = menu_nsstring(key, keylen);
	if (!title || !equivalent) {
		menu_release(title);
		menu_release(equivalent);
		return 0;
	}
	obj_t row = ((obj_t (*)(void *, void *, obj_t, obj_t, obj_t))objc_msgSend)(
	    menu, sel_registerName("addItemWithTitle:action:keyEquivalent:"), title,
	    sel_registerName("crustMenuSelected:"), equivalent);
	// The row copies both strings. It is +0: -addItemWithTitle:… created and kept it, so only the
	// two strings crust built with alloc/init need balancing here.
	menu_release(title);
	menu_release(equivalent);
	if (!row || !menu_responds(row, "setTarget:")) return 0;
	((void (*)(void *, void *, obj_t))objc_msgSend)(row, sel_registerName("setTarget:"),
	                                                menu_target);
	((void (*)(void *, void *, long long))objc_msgSend)(row, sel_registerName("setTag:"),
	                                                    (long long)tag);
	menu_mask(row, mask);
	return 1;
}

// An entry that owns a submenu: no action, so choosing it only opens the menu.
int menu_api_submenu(const char *label, long long len, const char *key, long long keylen,
                     int mask) {
	if (menu_depth < 1 || menu_depth >= MENU_MAX_DEPTH) return 0;
	obj_t menu = menu_stack[menu_depth - 1];
	if (!menu || !menu_has("NSMenu", "addItemWithTitle:action:keyEquivalent:")) return 0;
	if (!menu_has("NSMenu", "setSubmenu:forItem:")) return 0;
	obj_t title = menu_nsstring(label, len);
	obj_t equivalent = menu_nsstring(key, keylen);
	if (!title || !equivalent) {
		menu_release(title);
		menu_release(equivalent);
		return 0;
	}
	obj_t row = ((obj_t (*)(void *, void *, obj_t, obj_t, obj_t))objc_msgSend)(
	    menu, sel_registerName("addItemWithTitle:action:keyEquivalent:"), title, (obj_t)0,
	    equivalent);
	obj_t submenu = row ? menu_new_menu(title) : 0;
	// Both the row and the new submenu copied their title; our +1 strings end here. The submenu
	// keeps its own +1 on the stack until close, install or replace.
	menu_release(title);
	menu_release(equivalent);
	if (!submenu) return 0;
	((void (*)(void *, void *, obj_t, obj_t))objc_msgSend)(
	    menu, sel_registerName("setSubmenu:forItem:"), submenu, row);
	menu_mask(row, mask);
	menu_stack[menu_depth++] = submenu;
	return 1;
}

// A real separator: an actionless row would render as a disabled item instead.
int menu_api_separator(void) {
	if (menu_depth < 1) return 0;
	obj_t menu = menu_stack[menu_depth - 1];
	obj_t item_class = objc_getClass("NSMenuItem");
	if (!menu || !menu_responds(menu, "addItem:") || !menu_responds(item_class, "separatorItem"))
		return 0;
	obj_t row = ((obj_t (*)(void *, void *))objc_msgSend)(item_class,
	                                                     sel_registerName("separatorItem"));
	if (!row) return 0;
	((void (*)(void *, void *, obj_t))objc_msgSend)(menu, sel_registerName("addItem:"), row);
	return 1;
}

// Pop the submenu its children were added to; the root is closed by install or popup.
int menu_api_close(void) {
	if (menu_depth < 2) return 0;
	menu_depth--;
	// The parent row keeps the submenu alive; our +1 ends when its children are closed.
	menu_release(menu_stack[menu_depth]);
	menu_stack[menu_depth] = 0;
	return 1;
}

// Hand the finished root to NSApplication, which keeps it as the menu bar.
int menu_api_install(void) {
	if (menu_depth != 1) return 0;
	obj_t app = menu_app();
	if (!app || !menu_responds(app, "setMainMenu:")) return 0;
	((void (*)(void *, void *, obj_t))objc_msgSend)(app, sel_registerName("setMainMenu:"),
	                                                menu_stack[0]);
	// NSApplication retains the root (and its rows retain their submenus); drop every +1 crust
	// still owns after the install so a later begin can rebuild from a clean stack.
	for (int i = 0; i < menu_depth; i++) menu_release(menu_stack[i]);
	menu_depth = 0;
	return 1;
}

// The chosen row's index, read from the sender AppKit passes to the IMP.
int menu_api_tag(obj_t sender) {
	if (!sender || !menu_responds(sender, "tag")) return -1;
	return (int)((long long (*)(void *, void *))objc_msgSend)(sender, sel_registerName("tag"));
}
