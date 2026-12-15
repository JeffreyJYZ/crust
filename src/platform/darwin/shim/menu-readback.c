// --- main menu readback -----------------------------------------------------
// Part 2 of the main-menu shim, split at the line cap from menu.c and concatenated
// after it into the same translation unit. It reads the installed bar without a
// window or a key press, so a test can assert a shortcut instead of trusting it.
// `menu_has` and `obj_t` come from menu.c's half of the unit.

static long long menu_count(obj_t menu) {
	if (!menu_has(menu, "numberOfItems")) return -1;
	return ((long long (*)(void *, void *))objc_msgSend)(menu, sel_registerName("numberOfItems"));
}

static obj_t menu_item(obj_t menu, long long index) {
	if (!menu_has(menu, "itemAtIndex:")) return 0;
	return ((obj_t (*)(void *, void *, long long))objc_msgSend)(menu, sel_registerName("itemAtIndex:"),
	                                                            index);
}

// NSString content equality, decided in C: -UTF8String and a byte compare. Never a
// pointer compare, an NSString's identity is not its byte content.
static int menu_key_is(obj_t key, const char *want) {
	if (!menu_has(key, "UTF8String")) return 0;
	const char *got =
	    ((const char *(*)(void *, void *))objc_msgSend)(key, sel_registerName("UTF8String"));
	if (!got) return 0;
	long i = 0;
	while (want[i]) {
		if (got[i] != want[i]) return 0;
		i++;
	}
	return got[i] == 0 ? 1 : 0;
}

// Does any submenu of the installed main menu carry this action with this key
// equivalent? Searched by pair, not by position, so a missing shortcut is named
// as a shortcut rather than as a rearranged menu.
int shim_menu_has(const char *action_name, const char *key) {
	if (!action_name || !key) return 0;
	obj_t app = ((obj_t (*)(void *, void *))objc_msgSend)(objc_getClass("NSApplication"),
	                                                     sel_registerName("sharedApplication"));
	obj_t main_menu = menu_has(app, "mainMenu")
	                      ? ((obj_t (*)(void *, void *))objc_msgSend)(app,
	                                                                  sel_registerName("mainMenu"))
	                      : 0;
	long long entries = menu_count(main_menu);
	for (long long i = 0; i < entries; i++) {
		obj_t entry = menu_item(main_menu, i);
		obj_t submenu = menu_has(entry, "submenu")
		                    ? ((obj_t (*)(void *, void *))objc_msgSend)(entry,
		                                                                sel_registerName("submenu"))
		                    : 0;
		long long rows = menu_count(submenu);
		for (long long j = 0; j < rows; j++) {
			obj_t row = menu_item(submenu, j);
			if (!menu_has(row, "action") || !menu_has(row, "keyEquivalent")) continue;
			obj_t action =
			    ((obj_t (*)(void *, void *))objc_msgSend)(row, sel_registerName("action"));
			if (action != sel_registerName(action_name)) continue;
			obj_t equivalent =
			    ((obj_t (*)(void *, void *))objc_msgSend)(row, sel_registerName("keyEquivalent"));
			if (menu_key_is(equivalent, key)) return 1;
		}
	}
	return 0;
}

// The three shortcuts a human reported dead: ⌘Q, ⌘C, ⌘V. Read without a window and
// without a key press, so a test can assert the menu instead of trusting it.
int shim_menu_ready(void) {
	int quit = shim_menu_has("terminate:", "q");
	int copy = shim_menu_has("copy:", "c");
	int paste = shim_menu_has("paste:", "v");
	return quit && copy && paste ? 1 : 0;
}
