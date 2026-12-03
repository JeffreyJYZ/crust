// --- the box table: one positioned container per window ----------------------
// A GtkWindow takes exactly one child, so a second webview has nowhere to go:
// `gtk_container_add` on the window holds one, and the second call is a GTK
// warning with nothing on screen. Each window therefore gets a container of its
// own, and the app's own webview is that container's main child.
//
// GtkOverlay holds the app's page as its main child, which takes the whole window
// allocation with no handler in C. An embedded surface gets a GtkFixed of its
// own as an overlay child, and the webview lives inside that fixed: the overlay
// places the wrapper by points, and GtkFixed gives the webview its requested
// rectangle rather than the space left in the overlay. Measured on the ubuntu
// gate: a webview added to the overlay directly took 480x320 minus its margins
// at every size request, while the wrapper makes the request the allocation.
//
// Split from `41_container.c` at the line cap, and along the seam that matters:
// that part owns the resolved GTK pointers and the reads, this one owns the
// window-to-box table. The two are adjacent in the unit because the table calls
// `shim_overlay_new` and `shim_container_add`, which the other part resolves.

// The same ceiling as the window slots, because a box exists per window.
#define SHIM_BOX_MAX 32

typedef struct {
	void *win;
	void *box;
} shim_box;

static shim_box shim_boxes[SHIM_BOX_MAX];
static int shim_box_count;

// One box per window, created on first use and returned again after: attaching
// the app's webview and opening a surface later must reach the same container,
// or the surface lands in a box nothing sized.
void *shim_window_container(void *win) {
	if (!win) return 0;
	for (int i = 0; i < shim_box_count; i++)
		if (shim_boxes[i].win == win) return shim_boxes[i].box;
	if (!shim_overlay_new || !shim_container_add) return 0;
	void *box = shim_overlay_new();
	if (!box) return 0;
	// `gtk_container_add` on a GtkOverlay sets its main child, which is the one
	// that fills the window.
	shim_container_add(win, box);
	int slot = -1;
	for (int i = 0; i < shim_box_count; i++) {
		if (!shim_boxes[i].win) {
			slot = i;
			break;
		}
	}
	// The window table caps live windows at 32 and this caps boxes at 32, so no
	// window can exist whose box has nowhere to be recorded.
	if (slot < 0 && shim_box_count < SHIM_BOX_MAX) slot = shim_box_count++;
	if (slot < 0) return 0;
	shim_boxes[slot].win = win;
	shim_boxes[slot].box = box;
	return box;
}

/** The window that owns one positioned container, so a surface's records can follow its host. */
void *shim_box_window(void *box) {
	if (!box) return 0;
	for (int i = 0; i < shim_box_count; i++)
		if (shim_boxes[i].box == box) return shim_boxes[i].win;
	return 0;
}

// A destroyed window frees its box with it, so the entry must go too: a new
// window can land on the same address, and it needs a box of its own.
void shim_container_forget(void *win) {
	if (!win) return;
	for (int i = 0; i < shim_box_count; i++) {
		if (shim_boxes[i].win == win) {
			shim_boxes[i].win = 0;
			shim_boxes[i].box = 0;
			return;
		}
	}
}