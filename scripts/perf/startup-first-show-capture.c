// Scratch-only first-show scaffold, compiled by bun:ffi cc() in startup-first-show-native.ts.
// The shim owns app, window, webview and pump; this unit adds only what it has no symbol for:
// the page's done signal and a copy of the window server's own composited pixels.
typedef void *obj_t;
extern obj_t objc_msgSend(void *self, void *sel, ...);
extern obj_t objc_getClass(const char *name);
extern obj_t sel_registerName(const char *name);

typedef struct {
	double x, y, w, h;
} fs_rect;

// CoreGraphics, declared here so the unit needs no SDK header.
extern void *CGWindowListCreateImage(fs_rect rect, unsigned options, unsigned window,
                                     unsigned imageOptions);
extern unsigned long CGImageGetWidth(void *image);
extern unsigned long CGImageGetHeight(void *image);
extern void CGImageRelease(void *image);
extern void *CGColorSpaceCreateDeviceRGB(void);
extern void CGColorSpaceRelease(void *space);
extern void *CGBitmapContextCreate(void *data, unsigned long width, unsigned long height,
                                   unsigned long bits, unsigned long rowBytes, void *space,
                                   unsigned info);
extern void CGContextDrawImage(void *ctx, fs_rect rect, void *image);
extern void *CGBitmapContextGetData(void *ctx);
extern unsigned long CGBitmapContextGetBytesPerRow(void *ctx);
extern void CGContextRelease(void *ctx);
// POSIX file output, so the unit needs no stdio header under TinyCC. `open` is variadic in
// libc: declared fixed, arm64 puts the mode in a register the callee never reads and the file
// is created mode 0000.
extern int open(const char *path, int flags, ...);
extern long write(int fd, const void *buf, unsigned long count);
extern int close(int fd);

/** The page's done signal: its own rAF set document.title to DONE. */
int first_show_title_done(obj_t web) {
	if (!web) return 0;
	obj_t title = ((obj_t (*)(void *, void *))objc_msgSend)(web, sel_registerName("title"));
	if (!title) return 0;
	obj_t want = ((obj_t (*)(void *, void *, const char *))objc_msgSend)(
	    objc_getClass("NSString"), sel_registerName("stringWithUTF8String:"), "DONE");
	if (!want) return 0;
	return (int)(char)((char (*)(void *, void *, obj_t))objc_msgSend)(
	    title, sel_registerName("isEqualToString:"), want);
}

/** Decimal digits of `value` into `out`; returns how many were written. */
static int fs_put_uint(char *out, unsigned long value) {
	char digits[24];
	int n = 0;
	if (value == 0) {
		out[0] = '0';
		return 1;
	}
	while (value > 0) {
		digits[n++] = (char)('0' + (int)(value % 10));
		value /= 10;
	}
	for (int i = 0; i < n; i++) out[i] = digits[n - 1 - i];
	return n;
}

/**
 * Copy the window's composited pixels into `path` as "W H\n" plus RGBA rows.
 * The window server's own image is the evidence that a window actually
 * composites, so nothing is redrawn from the view hierarchy here.
 */
int first_show_capture(obj_t win, const char *path) {
	if (!win || !path) return 0;
	long long number =
	    ((long long (*)(void *, void *))objc_msgSend)(win, sel_registerName("windowNumber"));
	if (number <= 0) return 0;
	fs_rect all = {1.0 / 0.0, 1.0 / 0.0, 0, 0};
	// kCGWindowListOptionIncludingWindow 8, kCGWindowImageBoundsIgnoreFraming 1.
	void *image = CGWindowListCreateImage(all, 8, (unsigned)number, 1);
	if (!image) return 0;
	unsigned long w = CGImageGetWidth(image);
	unsigned long h = CGImageGetHeight(image);
	if (!w || !h) {
		CGImageRelease(image);
		return 0;
	}
	void *space = CGColorSpaceCreateDeviceRGB();
	void *ctx = CGBitmapContextCreate(0, w, h, 8, w * 4, space, 1);
	fs_rect draw = {0, 0, (double)w, (double)h};
	if (ctx) CGContextDrawImage(ctx, draw, image);
	int ok = 0;
	void *data = ctx ? CGBitmapContextGetData(ctx) : 0;
	unsigned long stride = ctx ? CGBitmapContextGetBytesPerRow(ctx) : 0;
	if (data) {
		char header[48];
		int n = 0;
		n += fs_put_uint(header + n, w);
		header[n++] = ' ';
		n += fs_put_uint(header + n, h);
		header[n++] = '\n';
		int fd = open(path, 0x601, 0644);
		if (fd >= 0) {
			long wroteHeader = write(fd, header, (unsigned long)n);
			long wrotePixels = write(fd, data, stride * h);
			ok = wroteHeader == n && wrotePixels == (long)(stride * h);
			close(fd);
		}
	}
	if (ctx) CGContextRelease(ctx);
	CGColorSpaceRelease(space);
	CGImageRelease(image);
	return ok;
}
