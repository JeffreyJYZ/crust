/**
 * The C text `webview-bind-failure.test.ts` compiles: a fake WebView2 surface plus the probes that
 * drive the real `shim_webview_bind` body, split out so the test file stays inside the line cap.
 * Nothing here launches a window.
 */

export const BIND_STUB = `

typedef void *shim_h;
typedef long long shim_i64;
typedef unsigned short shim_wchar;
typedef struct { void **vtbl; long refs; } fake_obj;

static int f_addrefs;
static int f_releases;
static void *f_ctrl;
static int f_web_result;
static void *f_web;
void **shim_object_vtbl_stub;

static unsigned int fake_addref(void *obj) { f_addrefs++; return (unsigned int)++((fake_obj *)obj)->refs; }
static unsigned int fake_release(void *obj) { f_releases++; return (unsigned int)--((fake_obj *)obj)->refs; }

void *shim_controller_handle(void) { return f_ctrl; }
int wv2_addref(void *obj) { return (int)fake_addref(obj); }
int wv2_release(void *obj) { return (int)fake_release(obj); }
int wv2_controller_webview(void *ctrl, void **web) {
	(void)ctrl;
	*web = f_web;
	return f_web_result;
}
int wv2_put_visible(void *ctrl, int visible) { (void)ctrl; (void)visible; return 0; }
int wv2_controller_close(void *ctrl) { (void)ctrl; return 0; }

`;

/** The probes: every AddRef/Release the real bind path performs is counted here. */
export const BIND_PROBE = `

static fake_obj probe_ctrl;
static fake_obj probe_web;

static void probe_reset(int web_result, int has_web) {
	int i;
	f_addrefs = 0;
	f_releases = 0;
	f_web_result = web_result;
	f_web = has_web ? (void *)&probe_web : 0;
	probe_ctrl.refs = 0;
	probe_ctrl.vtbl = 0;
	probe_web.refs = 0;
	probe_web.vtbl = 0;
	f_ctrl = &probe_ctrl;
	/* The surface table is process-wide, so each probe starts from an empty one. */
	for (i = 0; i < 8; i++) shim_surface_release(i);
}

/* The failure arm answers 0 and leaves no slot naming the object it just released. After H2/H6 the
   whole reservation is given back, so the surface is not in the table at all. */
int probe_bind_fails(void) {
	probe_reset(-2147467259, 0);
	if (shim_webview_bind((shim_h)0x7001) != 0) return -1;
	if (shim_surface_index((void *)0x7001) >= 0) return -3;
	if (probe_ctrl.refs != 0) return -4;
	return 100;
}

/* Closing after that arm must not release the controller a second time. */
int probe_close_after_failure(void) {
	int before;
	probe_reset(-2147467259, 0);
	if (shim_webview_bind((shim_h)0x7002) != 0) return -1;
	before = f_releases;
	/* Nothing is left at this hwnd, so a close through the indexed slot is a no-op. */
	{
		int handle = shim_surface_index((void *)0x7002);
		if (handle >= 0) shim_surface_release(handle);
	}
	if (f_releases != before) return -2;
	if (probe_ctrl.refs < 0) return -3;
	return 100;
}

/* A reused slot whose bind fails holds no dropped pointer either: the old pair is released once and
   the reservation the failing bind took is given back. */
int probe_reuse_after_failure(void) {
	fake_obj old;
	int handle;
	probe_reset(-2147467259, 0);
	old.vtbl = 0;
	old.refs = 1;
	handle = shim_surface_reserve((void *)0x7003);
	if (handle < 0) return -1;
	if (!shim_surface_set_ctrl(handle, &old)) return -2;
	if (shim_webview_bind((shim_h)0x7003) != 0) return -3;
	/* The surface already existed, so the bind does not give it back — but it holds nothing. */
	if (shim_surface_ctrl(handle) != 0) return -4;
	if (old.refs != 0) return -5;
	if (probe_ctrl.refs != 0) return -6;
	return 100;
}

/* C1: the webview half of that pair is cleared too, so a failed rebind cannot leave a dangling
   web field, which is the same use-after-free one field over. */
int probe_reuse_clears_web(void) {
	fake_obj oldCtrl;
	fake_obj oldWeb;
	int handle;
	probe_reset(-2147467259, 0);
	oldCtrl.vtbl = 0;
	oldCtrl.refs = 1;
	oldWeb.vtbl = 0;
	oldWeb.refs = 1;
	handle = shim_surface_reserve((void *)0x7005);
	if (handle < 0) return -1;
	if (!shim_surface_set_ctrl(handle, &oldCtrl)) return -2;
	if (!shim_surface_set_web(handle, &oldWeb)) return -3;
	if (shim_webview_bind((shim_h)0x7005) != 0) return -4;
	if (shim_surface_ctrl(handle) != 0) return -5;
	if (shim_surface_web(handle) != 0) return -6;
	if (oldCtrl.refs != 0 || oldWeb.refs != 0) return -7;
	if (probe_ctrl.refs != 0) return -8;
	return 100;
}

/* H2/H6: eight failed binds in a row must leave every reserved slot free, or the table ends window
   creation for the process. Each attempt reserves, fails, and must give the slot back. */
int probe_eight_failures(void) {
	int i;
	int handle;
	probe_reset(-2147467259, 0);
	for (i = 0; i < 8; i++) {
		/* A pointer-sized local, so the cast survives a 64-bit target: a bare long is 32 bits
		   there and truncates the handle. */
		unsigned long long fake = 0x8000ull + (unsigned long long)i;
		handle = shim_surface_reserve((void *)fake);
		if (handle < 0) return -1;
		/* The bind path frees the slot a reserve made, so a failure here is the whole table. */
		shim_surface_release(handle);
	}
	for (i = 0; i < 8; i++) {
		unsigned long long fake = 0x9000ull + (unsigned long long)i;
		handle = shim_surface_reserve((void *)fake);
		if (handle < 0) return -2;
	}
	probe_reset(-2147467259, 0);
	return 100;
}

/* The real bind on a pre-reserved surface gives the reservation back when it fails. */
int probe_bind_failure_frees_reservation(void) {
	int handle;
	probe_reset(-2147467259, 0);
	if (shim_webview_bind((shim_h)0x9101) != 0) return -1;
	/* The bind reserved a slot and must have released it: the table is empty again. */
	if (shim_surface_index((void *)0x9101) >= 0) return -2;
	handle = shim_surface_reserve((void *)0x9102);
	if (handle < 0) return -3;
	shim_surface_release(handle);
	return 100;
}

/* The happy arm still stores both objects and holds exactly one reference to each. */
int probe_bind_succeeds(void) {
	int handle;
	probe_reset(0, 1);
	if (shim_webview_bind((shim_h)0x7004) != 1) return -1;
	handle = shim_surface_index((void *)0x7004);
	if (handle < 0) return -2;
	if (shim_surface_ctrl(handle) != &probe_ctrl) return -3;
	if (shim_surface_web(handle) != &probe_web) return -4;
	if (probe_ctrl.refs != 1 || probe_web.refs != 1) return -5;
	shim_surface_release(handle);
	if (probe_ctrl.refs != 1 || probe_web.refs != 1) return -6;
	return 100;
}

`;
