// --- main menu identity ----------------------------------------------------
// The bar menu.c installs is remembered on the NSMenu itself, so the crust:menu unit (a separate
// compilation) can answer isDefault without sharing this unit's statics. The key is a selector
// pointer: the ObjC runtime uniques selectors process-wide, which is the one address two units
// agree on. Policy 0 is OBJC_ASSOCIATION_ASSIGN: -[NSApplication setMainMenu:] already owns the
// bar, so a RETAIN here would only add a cycle.
extern void objc_setAssociatedObject(void *object, const void *key, void *value, int policy);

static void menu_mark_default(obj_t bar) {
	if (!bar) return;
	objc_setAssociatedObject(bar, sel_registerName("crustDefaultMenuBar"), bar, 0);
}
