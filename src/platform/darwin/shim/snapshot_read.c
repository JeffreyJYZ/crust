// --- snapshot reads --------------------------------------------------------
// The second half of the snapshot unit, joined with `123_snapshot.c` by snapshot-unit.ts: these read
// the pictures that part's completion handlers filled, and they live here only so neither file
// passes the line cap. Nothing here is a second marshalling path — the bytes cross exactly as
// 101_clipboard_image.c's do, a length first and then an exact-size copy.
//
// **Every read names its capture generation.** One `shot_png` meant a read could return another
// capture's picture; a read without an id could return the newest one after the caller's own was
// freed. `id` is what the caller's completion reported, so the answer is its own bytes or a refusal.

long long crust_shot_width(int id) {
	shot_picture *picture = shot_picture_for(id);
	return picture ? picture->px_w : 0;
}

long long crust_shot_height(int id) {
	shot_picture *picture = shot_picture_for(id);
	return picture ? picture->px_h : 0;
}

// Bitmap pixels per point, measured from the picture: 2 on a Retina display, 1 on a plain one.
double crust_shot_scale(int id) {
	shot_picture *picture = shot_picture_for(id);
	return picture ? picture->scale : 0.0;
}

// 1 when the finished bitmap has one distinct colour and zero differing pixels. Read from the
// bitmap rep, not from compressed bytes: a caller still needs the composited bit to know whether
// this is a never-drawn view or a page that meant to be one flat colour.
int crust_shot_flat(int id) {
	shot_picture *picture = shot_picture_for(id);
	return picture ? picture->flat : 0;
}

// The full PNG length for one generation, so a caller whose buffer was too small can ask again with
// an exact one; -1 when that capture produced no picture (or has already been read).
long long crust_shot_length(int id) {
	shot_picture *picture = shot_picture_for(id);
	if (!picture || !picture->png) return -1;
	return shot_integer(picture->png, "length");
}

// PNG bytes for one generation into `dst`, reporting the full length the way the clipboard image read
// does. Reading is a copy, not a take: a caller may re-read its own capture, and the slot is reused
// only when SHOT_PICTURES captures are all unread.
long long crust_shot_read(int id, char *dst, long long cap) {
	shot_picture *picture = shot_picture_for(id);
	long long length;
	const char *bytes;
	long long copied;
	long long i;
	if (!picture || !picture->png) return -1;
	length = shot_integer(picture->png, "length");
	if (length <= 0) return -1;
	if (!dst || cap <= 0) return length;
	bytes = ((const char *(*)(void *, void *))objc_msgSend)(picture->png, sel_registerName("bytes"));
	if (!bytes) return -1;
	copied = length < cap ? length : cap;
	for (i = 0; i < copied; i++) dst[i] = bytes[i];
	return length;
}

// Release one generation's picture, for a caller that has read it and will not ask again. The slot
// then serves the next capture instead of waiting for the pool to wrap.
void crust_shot_forget(int id) {
	shot_picture *picture = shot_picture_for(id);
	if (picture) shot_picture_release(picture);
}

// 1 when the global completion block is built, which is the half a suite can prove with no window.
int crust_shot_block_ready(void) { return shot_block_init(); }
