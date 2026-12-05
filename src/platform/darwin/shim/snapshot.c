// --- snapshot: the page as the webview rendered it -------------------------
// `-[WKWebView takeSnapshotWithConfiguration:completionHandler:]` takes a block, and a block
// cannot cross bun:ffi, so this unit builds GLOBAL blocks the way 108_find.c and
// 70_sheet_block.c do: plain memory { isa, flags, reserved, invoke, descriptor }, isa from
// objc_getClass("__NSGlobalBlock__"), bit 28 set and bit 30 (BLOCK_HAS_SIGNATURE) deliberately
// clear, because setting it without a real signature makes the runtime read past the struct.
// An immutable block per capture lives in 125_snapshot_ids.c, so a completion says which render it
// finished even when five supersessions have happened, see that unit for why a shared slot cross-talks.
//
// The picture never leaves C either. The handler encodes it to PNG at once, keeps that NSData,
// and reports the byte length, so the caller can ask again with an exact-size buffer exactly as
// 101_clipboard_image.c does for a pasteboard NSImage. Nothing here reads the display: this is
// WebKit's own render, so no Screen Recording grant is involved and CGWindowListCreateImage is
// never called. The reads are a second part, joined into the same unit by snapshot-unit.ts.

typedef void *shot_t;

extern shot_t objc_msgSend(void *self, void *sel, ...);
extern shot_t objc_getClass(const char *name);
extern shot_t sel_registerName(const char *name);
extern shot_t __CFStringMakeConstantString(const char *cstr);

#define SHOT_BLOCK_IS_GLOBAL (1 << 28)

/** NSBitmapImageFileTypePNG. No header is reachable from TinyCC, and it has been 4 since it existed. */
enum { SHOT_PNG_TYPE = 4 };

/** `crust_shot_take`'s answers; only `started` means a picture is on its way. */
enum { SHOT_STARTED = 0, SHOT_UNAVAILABLE = 1, SHOT_NO_CONFIG = 2, SHOT_NO_BLOCK = 3 };

/** The block a capture's id owns, chosen in 125_snapshot_ids.c before the send. */
static void *shot_block_for(int id);

/** A block whose send never started is released here, because WebKit will never call it. */
static void crust_shot_block_release(void *block);

/** Flatness measured in 127_snapshot_flat.c from the bitmap rep this file encodes. */
static int shot_bitmap_flat(shot_t rep);

/** The JSCallback bun:ffi hands out: (id, 1) for a picture, (id, 0) for a refusal. */
static int (*shot_sink)(int id, int ok) = 0;

/**
 * The per-capture picture slots and frame widths live in `snapshot_pictures.c`, joined after this
 * part: one static picture let a late finish for A release capture B's unread bytes (O1). The struct
 * is defined here because the reads that name its fields compile after the helper part.
 */
#define SHOT_PICTURES 8
#define SHOT_FRAMES 8

typedef struct shot_picture {
	int id; /* 0 while the slot is free; the generation once a capture has written it */
	shot_t png;
	long long px_w;
	long long px_h;
	double scale;
	int flat;
} shot_picture;

static shot_picture shot_pictures[SHOT_PICTURES];
static struct {
	int id;
	double width;
} shot_frames[SHOT_FRAMES];

static shot_picture *shot_picture_for(int id);
static shot_picture *shot_picture_take(int id);
static void shot_picture_release(shot_picture *picture);
static double shot_frame_get(int id);
static void shot_frame_set(int id, double width);

static int shot_has(shot_t obj, const char *name) {
	if (!obj) return 0;
	return (int)(char)((char (*)(void *, void *, void *))objc_msgSend)(
	    obj, sel_registerName("respondsToSelector:"), sel_registerName(name));
}

static long long shot_integer(shot_t obj, const char *name) {
	if (!obj) return 0;
	return ((long long (*)(void *, void *))objc_msgSend)(obj, sel_registerName(name));
}

// The webview's width in points, through `valueForKey:` so no struct crosses bun:ffi: NSView
// boxes its frame in an NSValue, the same read shim_frame_num uses. 0 when it cannot be read, and
// then the scale stays 1 rather than being invented from a missing frame.
static double shot_width_points(shot_t view) {
	shot_t key = __CFStringMakeConstantString("frame");
	shot_t box;
	double rect[4] = {0, 0, 0, 0};
	if (!key) return 0;
	box = ((shot_t (*)(void *, void *, shot_t))objc_msgSend)(
	    view, sel_registerName("valueForKey:"), key);
	if (!box) return 0;
	((void (*)(void *, void *, void *))objc_msgSend)(box, sel_registerName("getValue:"), rect);
	return rect[2];
}

// PNG bytes of one snapshot image, retained. Pixels come from the bitmap rep itself, so what the
// caller reports as width and height is what the picture holds, never what the window should be.
// Not static: `snapshot_pictures.c`'s `shot_finish` is the caller, and it lives in the next part.
shot_t shot_encode(shot_t image, long long *w, long long *h, int *flat) {
	shot_t tiff;
	shot_t rep_class;
	shot_t rep;
	shot_t png;
	*flat = 0;
	if (!shot_has(image, "TIFFRepresentation")) return 0;
	tiff = ((shot_t (*)(void *, void *))objc_msgSend)(image, sel_registerName("TIFFRepresentation"));
	if (!tiff) return 0;
	rep_class = objc_getClass("NSBitmapImageRep");
	if (!shot_has(rep_class, "imageRepWithData:")) return 0;
	rep = ((shot_t (*)(void *, void *, shot_t))objc_msgSend)(
	    rep_class, sel_registerName("imageRepWithData:"), tiff);
	if (!shot_has(rep, "representationUsingType:properties:")) return 0;
	*flat = shot_bitmap_flat(rep);
	*w = shot_integer(rep, "pixelsWide");
	*h = shot_integer(rep, "pixelsHigh");
	if (*w <= 1 || *h <= 1) return 0;
	// A capture that hands back no opaque pixels is not a picture, whatever WebKit said: treat it
	// as a refusal so the caller gets a named reason instead of a blank PNG (CI runners whose
	// window never composites land here). 3-sample (no alpha) bitmaps are always opaque.
	{
		long long samples = shot_integer(rep, "samplesPerPixel");
		long long stride = shot_integer(rep, "bytesPerRow");
		unsigned char *data;
		long long i, total;
		if (samples == 4 && stride > 0) {
			data = ((unsigned char *(*)(void *, void *))objc_msgSend)(rep, sel_registerName("bitmapData"));
			if (data) {
				total = (*w) * (*h);
				for (i = 0; i < total; i++)
					if (data[i * 4 + 3] > 0) break;
				if (i >= total) return 0;
			}
		}
	}
	// A nil properties dictionary is documented as acceptable.
	png = ((shot_t (*)(void *, void *, long long, shot_t))objc_msgSend)(
	    rep, sel_registerName("representationUsingType:properties:"), (long long)SHOT_PNG_TYPE,
	    (shot_t)0);
	if (!png) return 0;
	return ((shot_t (*)(void *, void *))objc_msgSend)(png, sel_registerName("retain"));
}

/** The slot a capture may write; `snapshot_pictures.c` owns the pool and `shot_finish` that fills it. */
void shot_finish(void *image, void *error, int id);

void crust_shot_set_sink(void *sink) { shot_sink = (int (*)(int, int))sink; }

// 1 when the webview can render a picture at all: the configuration class, the global block class
// and the selector, so a system without them is refused by name instead of sending into nil.
int crust_shot_available(void *web) {
	if (!web) return 0;
	if (!objc_getClass("WKSnapshotConfiguration")) return 0;
	if (!objc_getClass("__NSGlobalBlock__")) return 0;
	return shot_has(web, "takeSnapshotWithConfiguration:completionHandler:");
}

// UNSUPPORTED WebKit SPI: _setWindowOcclusionDetectionEnabled:. A probe's window can be off every
// Space, so WebKit suspends its display link and takeSnapshot never calls back. Disabling detection
// keeps the view rendering. Returns 1 only when the selector existed; the caller names that absence
// rather than crashing. The perf harness uses the same selector, for the same reason.
int crust_shot_occlusion(void *web, int enabled) {
	const char *name = "_setWindowOcclusionDetectionEnabled:";
	if (!web || !shot_has(web, name)) return 0;
	((void (*)(void *, void *, char))objc_msgSend)(
	    web, sel_registerName(name), enabled ? 1 : 0);
	return 1;
}

// 0 started, 1 no webview or no snapshot selector, 2 the configuration did not build, 3 the
// completion block could not be built. The configuration is a default one: no `snapshotWidth`, so
// WebKit renders the view's own bounds, and a default rect, which is the whole view. `id` is the
// capture generation the caller will use to discard a completion that is no longer wanted.
int crust_shot_take(void *web, int id) {
	shot_t config;
	void *block;
	if (!crust_shot_available(web)) return SHOT_UNAVAILABLE;
	block = shot_block_for(id);
	if (!block) return SHOT_NO_BLOCK;
	config = ((shot_t (*)(void *, void *))objc_msgSend)(
	    objc_getClass("WKSnapshotConfiguration"), sel_registerName("new"));
	if (!config) {
		crust_shot_block_release(block);
		return SHOT_NO_CONFIG;
	}
	// Only this generation's frame width. Clearing "the previous picture" here is what released a
	// still-unread capture another window had just written, so nothing is cleared on start.
	shot_frame_set(id, shot_width_points(web));
	((void (*)(void *, void *, shot_t, void *))objc_msgSend)(
	    web, sel_registerName("takeSnapshotWithConfiguration:completionHandler:"), config, block);
	((void (*)(void *, void *))objc_msgSend)(config, sel_registerName("release"));
	return SHOT_STARTED;
}
