// --- insets: four margins resolved against the parent's client area ----------
// A child with margins is re-placed by WM_SIZE, so the surface keeps its distance from every edge
// when the window changes size. The table is small and keyed by HWND; a child without an entry is
// absolute and is left alone by the relayout. Split from `57_browser.c` for the line cap; the two
// parts are one translation unit, so the forward declaration in `57` reaches this definition.
#define SHIM_CHILD_INSETS_MAX 8

typedef struct {
	shim_h child;
	shim_h parent;
	int top, right, bottom, left;
} shim_child_insets;

static shim_child_insets g_child_insets[SHIM_CHILD_INSETS_MAX];

static void shim_child_insets_forget(shim_h child) {
	int i;
	if (!child) return;
	for (i = 0; i < SHIM_CHILD_INSETS_MAX; i++)
		if (g_child_insets[i].child == child) g_child_insets[i].child = 0;
}

static shim_child_insets *shim_child_insets_slot(shim_h child) {
	int i, free = -1;
	if (!child) return 0;
	for (i = 0; i < SHIM_CHILD_INSETS_MAX; i++) {
		if (g_child_insets[i].child == child) return &g_child_insets[i];
		if (free < 0 && !g_child_insets[i].child) free = i;
	}
	return free < 0 ? 0 : &g_child_insets[free];
}

// The client area minus the four margins, placed at the margins. 0 when the parent cannot answer.
static int shim_child_place_insets(shim_child_insets *entry) {
	int rect[4];
	int w, h;
	if (!entry || !entry->child || !entry->parent) return 0;
	if (!GetClientRect(entry->parent, rect)) return 0;
	w = (rect[2] - rect[0]) - entry->left - entry->right;
	h = (rect[3] - rect[1]) - entry->top - entry->bottom;
	if (w < 0) w = 0;
	if (h < 0) h = 0;
	return SetWindowPos(entry->child, 0, entry->left, entry->top, w, h, SHIM_SWP_GEOMETRY) ? 1 : 0;
}

int shim_child_set_insets(shim_h child, shim_h parent, int top, int right, int bottom, int left) {
	shim_child_insets *entry;
	if (!child || !parent) return 0;
	entry = shim_child_insets_slot(child);
	if (!entry) return 0;
	entry->child = child;
	entry->parent = parent;
	entry->top = top;
	entry->right = right;
	entry->bottom = bottom;
	entry->left = left;
	return shim_child_place_insets(entry);
}

// WM_SIZE calls this after resizing the app's own controller: every inset child of that window is
// re-placed at the new client size. Absolute children are not in the table and never move.
void shim_child_relayout(shim_h parent) {
	int i;
	if (!parent) return;
	for (i = 0; i < SHIM_CHILD_INSETS_MAX; i++)
		if (g_child_insets[i].child && g_child_insets[i].parent == parent)
			shim_child_place_insets(&g_child_insets[i]);
}

// SW_HIDE removes the child from both the screen and hit-testing; SW_SHOW brings back the last
// rectangle, which the table (or the child's own position) still holds.
int shim_child_set_visible(shim_h child, int visible) {
	if (!child) return 0;
	ShowWindow(child, visible ? SHIM_SW_SHOW : SHIM_SW_HIDE);
	return 1;
}