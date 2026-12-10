// --- a surface's policy: refused new windows, denied capture --------------
// A browser surface is an ordinary WebKitWebView placed in a window's container, so the two policies
// darwin installs in a `WKUIDelegate` are GTK signals here:
//   - `create` refuses every new view and reports its URL, so `target=_blank` and `window.open` never
//     become a second webview. The URL reaches JavaScript, and the plugin decides what a click means.
//   - `permission-request` answers FALSE, which denies microphone, camera, geolocation and clipboard
//     reads outright: a remote page inside the app must never be able to ask the process for them.
//
// The surface carries no bridge token at all, the plugin builds it from a fresh view, so
// `window.crust` does not exist inside it.

#define SHIM_BROWSER_POPUP_CAP 2048

// The one sink a refused new window is reported through; a GObject signal handler may not cross
// bun:ffi, so the URL is read back through `shim_browser_popup_url`.
static int (*shim_browser_sink)(int kind, int count, void *web);
// Two buffers, not one: a navigation committing after a refused popup used to overwrite its URL
// before JavaScript read it, and made `urlOf(kind)` a dead ternary in the JS layer.
static char shim_browser_popup[SHIM_BROWSER_POPUP_CAP];
static char shim_browser_navigation[SHIM_BROWSER_POPUP_CAP];
static int shim_browser_count;
// Kind 0 is a refused new window, kind 1 a `decide-policy` navigation asking to be allowed.
static int (*shim_browser_decision_sink)(int kind, int count, void *web);

static void *(*shim_action_request)(void *action);
static const char *(*shim_request_uri)(void *request);
static void *(*shim_policy_action)(void *decision);
static void (*shim_policy_ignore)(void *decision);
static int shim_browser_resolved;

// Resolved from the WebKit handle the prelude opened, on first use: an older WebKitGTK that lacks
// `webkit_navigation_action_get_request` refuses the URL report and still refuses the new window.
void shim_browser_reset(void) {
	shim_action_request = 0;
	shim_request_uri = 0;
	shim_policy_action = 0;
	shim_policy_ignore = 0;
	shim_browser_resolved = 0;
}

static void shim_browser_resolve(void) {
	if (shim_browser_resolved) return;
	shim_browser_resolved = 1;
	void *h = shim_webkit_handle();
	shim_action_request =
	    (void *(*)(void *))shim_sym_or_null(h, "webkit_navigation_action_get_request");
	shim_request_uri = (const char *(*)(void *))shim_sym_or_null(h, "webkit_uri_request_get_uri");
	shim_policy_action =
	    (void *(*)(void *))shim_sym_or_null(h, "webkit_policy_decision_get_navigate_action");
	shim_policy_ignore = (void (*)(void *))shim_sym_or_null(h, "webkit_policy_decision_ignore");
}

// The action's target URI into the caller's buffer; an action with no request leaves it empty.
static void shim_browser_record(char *dst, void *action) {
	const char *uri = 0;
	dst[0] = 0;
	shim_browser_resolve();
	if (action && shim_action_request && shim_request_uri) {
		void *request = shim_action_request(action);
		if (request) uri = shim_request_uri(request);
	}
	if (uri) shim_copy_text(dst, SHIM_BROWSER_POPUP_CAP, uri);
}

// Returning NULL is the refusal: WebKit creates no second view, and the URL goes to JavaScript.
static void *shim_browser_created(void *web, void *action, void *data) {
	(void)data;
	shim_browser_record(shim_browser_popup, action);
	shim_browser_count++;
	if (shim_browser_sink) shim_browser_sink(0, shim_browser_count, web);
	return 0;
}

/**
 * `decide-policy` runs for every commit: the first load, clicks, scripted `location` and each hop of
 * a redirect. Only WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION (0) carries a URI to gate. A refused
 * navigation is ignored and the signal handled, so WebKit's default `use()` cannot commit it and the
 * surface keeps its previous page. An allowed one returns FALSE to let the default accept it.
 */
static int shim_browser_decide(void *web, void *decision, int type, void *data) {
	(void)data;
	if (type != 0) return 0;
	shim_browser_resolve();
	void *action = shim_policy_action ? shim_policy_action(decision) : 0;
	shim_browser_record(shim_browser_navigation, action);
	// No URI means there is nothing to gate: an older WebKit without the request getters, or a
	// decision without an action, must not turn into a cancelled first load.
	if (!shim_browser_navigation[0]) return 0;
	shim_browser_count++;
	int allowed = shim_browser_decision_sink
	                  ? shim_browser_decision_sink(1, shim_browser_count, web)
	                  : 1;
	if (allowed != 0) return 0;
	if (shim_policy_ignore) shim_policy_ignore(decision);
	return 1;
}

// FALSE denies. WebKit's own `permission-request` contract is deny-on-unhandled, and this layer makes
// that explicit rather than relying on it.
static int shim_browser_denied(void *web, void *request, void *data) {
	(void)web;
	(void)request;
	(void)data;
	return 0;
}

/** Refuse new windows for one surface; 1 connected, 0 when the signal could not be. */
int shim_browser_watch_popups(void *web) {
	if (!web || !shim_view_connect) return 0;
	shim_browser_resolve();
	return shim_view_connect(web, "create", (void *)shim_browser_created, 0, 0, 0) ? 1 : 0;
}

/** Deny every permission request a surface's page makes. */
int shim_browser_deny_capture(void *web) {
	if (!web || !shim_view_connect) return 0;
	return shim_view_connect(web, "permission-request", (void *)shim_browser_denied, 0, 0, 0) ? 1 : 0;
}

/** Gate every navigation of one surface, including redirects and the first load. */
int shim_browser_watch_nav(void *web) {
	if (!web || !shim_view_connect) return 0;
	shim_browser_resolve();
	return shim_view_connect(web, "decide-policy", (void *)shim_browser_decide, 0, 0, 0) ? 1 : 0;
}

void shim_browser_set_sink(void *sink) { shim_browser_sink = (int (*)(int, int, void *))sink; }

void shim_browser_set_decision_sink(void *sink) {
	shim_browser_decision_sink = (int (*)(int, int, void *))sink;
}

int shim_browser_popups(void) { return shim_browser_count; }

// One bounded UTF-8 readback, with the full length and a terminator in the caller's buffer.
static int shim_browser_copy_url(const char *source, char *dst, int cap) {
	int length = 0;
	int take;
	if (!dst || cap <= 0) return 0;
	while (source[length]) length++;
	take = length < cap - 1 ? length : cap - 1;
	for (int i = 0; i < take; i++) dst[i] = source[i];
	dst[take] = 0;
	return length;
}

// The URL of the last refused new window, and of the last navigation decision. Separate buffers:
// reading one can no longer destroy the other, so `urlOf(kind)` has a real source for each kind.
int shim_browser_popup_url(char *dst, int cap) {
	return shim_browser_copy_url(shim_browser_popup, dst, cap);
}

int shim_browser_navigation_url(char *dst, int cap) {
	return shim_browser_copy_url(shim_browser_navigation, dst, cap);
}

// One step through the view's own history. 1 when it moved, 0 when there is nothing to step to.
// The gate is the same `can_go_*` read a `state` answers, so a caller never reports a move that did
// not happen, and both entry points live here rather than in the webview part because a history
// step is a surface command, not a property of the view.
static int shim_browser_step(void *web, int (*can)(WebKitWebView *), void (*step)(WebKitWebView *)) {
	if (!web || !can || !step || !can((WebKitWebView *)web)) return 0;
	step((WebKitWebView *)web);
	return 1;
}

int shim_webview_go_back(void *web) {
	return shim_browser_step(web, shim_view_can_back, shim_view_go_back);
}

int shim_webview_go_forward(void *web) {
	return shim_browser_step(web, shim_view_can_forward, shim_view_go_forward);
}
