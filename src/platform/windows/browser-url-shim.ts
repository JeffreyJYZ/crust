/**
 * The fake Win32/COM surface `browser-url-identity.test.ts` compiles the real event part against.
 * Its own module so the test file stays inside the line cap, and because the stub is C text rather
 * than an assertion: nothing here launches a window or a WebView2.
 */
export const SHIM_STUB = `
typedef void *shim_h;
typedef long long shim_i64;
typedef unsigned long long shim_u64;
typedef unsigned short shim_wchar;
#define SHIM_MAX_SURFACES 8
#define SHIM_SLOT_NEWWINDOW_GET_URI 1
#define SHIM_SLOT_NEWWINDOW_PUT_HANDLED 2
#define SHIM_SLOT_NAV_ARGS_GET_URI 1
#define SHIM_SLOT_NAV_ARGS_PUT_CANCEL 2
#define SHIM_SLOT_WEBVIEW_ADD_NAV_STARTING 3
#define SHIM_SLOT_WEBVIEW_ADD_NAV_COMPLETED 4
#define SHIM_SLOT_WEBVIEW_ADD_NEW_WINDOW 5

static shim_wchar g_text[4096];
static void *fake_args[16];

void **shim_object_vtbl(void *obj) { return obj ? *(void ***)obj : 0; }
int shim_slot_ok(void **vt, int slot) { return vt && vt[slot] ? 1 : 0; }
int shim_win32_load(void) { return 1; }
int WideCharToMultiByte(unsigned int cp, unsigned int f, const shim_wchar *s, int n, char *d, int c,
                        const char *a, const char *b) {
	int need = 0;
	int i;
	(void)cp; (void)f; (void)a; (void)b;
	while (s[need]) need++;
	if (d && c > 0) {
		for (i = 0; i < need && i < c; i++) d[i] = (char)s[i];
	}
	return need;
}
void shim_browser_free(void *p) { (void)p; }
/* The shim's own bounded UTF-8 copy, declared here so this probe does not need 50_clipboard.c. */
static int shim_utf8(const shim_wchar *src, int srclen, char *dst, int cap) {
	int need = 0;
	int take;
	int i;
	if (!src || srclen < 0) return -1;
	while (need < srclen && src[need]) need++;
	if (dst && cap > 0) {
		take = need < cap - 1 ? need : cap - 1;
		for (i = 0; i < take; i++) dst[i] = (char)src[i];
		dst[take] = 0;
	}
	return need;
}
void shim_surface_set_loading(int handle, int loading) { (void)handle; (void)loading; }
void *shim_surface_web(int handle) { (void)handle; return 0; }
int shim_surface_flag(int handle, int which) { (void)handle; (void)which; return 1; }
int shim_surface_set_flag(int handle, int which, int value) { (void)handle; (void)which; (void)value; return 1; }

/* get_Uri writes into the shared wide buffer the probe filled. */
static int get_uri(void *self, shim_wchar **out) { (void)self; *out = g_text; return 0; }
static int put_handled(void *self, int handled) { (void)self; (void)handled; return 0; }
static int put_cancel(void *self, int cancel) { (void)self; (void)cancel; return 0; }
static void *args_vtbl[8];

static int stub_len(const char *a) {
	int n = 0;
	while (a[n]) n++;
	return n;
}
static int stub_same(const char *a, const char *b) {
	while (*a && *a == *b) { a++; b++; }
	return *a == *b;
}
`;
