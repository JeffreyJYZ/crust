// --- snapshot pictures: the slot one capture's render writes into ----------
// Joined into the snapshot unit by snapshot-unit.ts, after `snapshot.c` (which owns the pool, its
// struct and the frame table) and before `snapshot_ids.c`, whose `shot_finish` this defines.
//
// **The picture is per capture, not one static.** A late callback for capture A used to begin with
// `shot_clear()`, which released the `shot_png` capture B had just written and B had not read yet  - 
// the promise was saved by the id filter but the bytes were gone, so B answered "produced no PNG
// bytes" for a render that succeeded. Each capture writes its own slot and each read names the
// generation it wants, the same rule the completion blocks follow.

/**
 * The webview's width is recorded per capture id: scale is measured from the width THIS capture was
 * asked at. One static made a late finish for A recompute B's scale from A's window (O1, second half).
 */
static void shot_frame_set(int id, double width) {
	int i;
	for (i = 0; i < SHOT_FRAMES; i++) {
		if (shot_frames[i].id == id || shot_frames[i].id == 0) {
			shot_frames[i].id = id;
			shot_frames[i].width = width;
			return;
		}
	}
	shot_frames[(unsigned)id % SHOT_FRAMES].id = id;
	shot_frames[(unsigned)id % SHOT_FRAMES].width = width;
}

static double shot_frame_get(int id) {
	int i;
	for (i = 0; i < SHOT_FRAMES; i++)
		if (shot_frames[i].id == id) return shot_frames[i].width;
	return 0;
}

static void shot_picture_release(shot_picture *picture) {
	if (picture->png) {
		((void (*)(void *, void *))objc_msgSend)(picture->png, sel_registerName("release"));
		picture->png = 0;
	}
	picture->px_w = 0;
	picture->px_h = 0;
	picture->scale = 1.0;
	picture->flat = 0;
	picture->id = 0;
}

/** The slot this generation owns, or 0 when it has not written one. */
static shot_picture *shot_picture_for(int id) {
	int i;
	if (id <= 0) return 0;
	for (i = 0; i < SHOT_PICTURES; i++)
		if (shot_pictures[i].id == id) return &shot_pictures[i];
	return 0;
}

/**
 * The slot a capture may write: its own (a re-finish), else a free one, else, with every slot holding
 * an unread picture, the one its id maps to. That last case frees a picture whose generation nobody
 * has read, which is bounded by SHOT_PICTURES and far better than one static that frees on every finish.
 */
static shot_picture *shot_picture_take(int id) {
	int i;
	shot_picture *fallback;
	for (i = 0; i < SHOT_PICTURES; i++)
		if (shot_pictures[i].id == id) {
			shot_picture_release(&shot_pictures[i]);
			return &shot_pictures[i];
		}
	for (i = 0; i < SHOT_PICTURES; i++)
		if (shot_pictures[i].id == 0) return &shot_pictures[i];
	fallback = &shot_pictures[(unsigned)id % SHOT_PICTURES];
	shot_picture_release(fallback);
	return fallback;
}

// Runs on the main thread once WebKit has rendered one known id. The encode happens here, before
// the caller is told, so a caller that wakes reads one complete picture rather than a half-written
// one. The sink carries the id, so a render superseded in JS cannot settle the newer promise.
//
// **The bytes go into THIS id's slot.** A late finish for capture A must not touch the picture
// capture B has already written and not yet read, which is what one `shot_png` plus a leading
// `shot_clear()` did (O1): the promise was saved by the id filter and the picture was not.
void shot_finish(void *image, void *error, int id) {
	long long w = 0;
	long long h = 0;
	int flat = 0;
	shot_t png;
	shot_picture *picture;
	int ok = 0;
	if (id <= 0) return;
	if (image && !error) {
		png = shot_encode(image, &w, &h, &flat);
		if (png) {
			picture = shot_picture_take(id);
			picture->png = png;
			picture->px_w = w;
			picture->px_h = h;
			picture->flat = flat;
			picture->scale = shot_frame_get(id) > 0 ? (double)w / shot_frame_get(id) : 1.0;
			picture->id = id;
			ok = 1;
		}
	}
	// A refusal clears only this generation's slot, so the caller cannot read bytes from an older
	// capture that happen to still be there.
	if (!ok) {
		picture = shot_picture_for(id);
		if (picture) shot_picture_release(picture);
	}
	if (shot_sink) shot_sink(id, ok);
}
