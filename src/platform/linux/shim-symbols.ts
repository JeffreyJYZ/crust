/**
 * The `bun:ffi` declaration map for the Linux shim, every entry point `shim()` hands back, as JS
 * sees it. Split out of `shim-ffi.ts` when that file reached the line cap, and because the map and
 * the compile step are two responsibilities: the map is a table, and `shim-ffi.ts` is the one
 * compile per process plus the error translation.
 *
 * Every `cstring` argument is a NUL-terminated byte buffer, never a JavaScript string, bun:ffi
 * throws on one, measured against real GTK. Every pointer is opaque: no struct and no object crosses
 * this boundary in either direction.
 */
import { FFIType } from "bun:ffi";

const P = FFIType.ptr;
const I32 = FFIType.i32;
const I64 = FFIType.i64;
const V = FFIType.void;
const CS = FFIType.cstring;

export const shimSymbols = {
	shim_lib_open: { args: [], returns: I32 },
	shim_lib_error_text: { args: [], returns: CS },

	shim_gtk_init: { args: [], returns: I32 },
	shim_pump: { args: [], returns: I32 },

	shim_window_new: { args: [CS, I32, I32, I32, I32], returns: P },
	shim_window_container: { args: [P], returns: P },
	shim_window_attach: { args: [P, P], returns: I32 },
	shim_window_show: { args: [P], returns: V },
	shim_window_destroy: { args: [P], returns: V },
	shim_window_alive: { args: [P], returns: I32 },

	shim_webview_new: { args: [], returns: P },
	shim_webview_load: { args: [P, CS], returns: I32 },
	// A surface is placed into a window's container at a rectangle in points: box, view, x, y, w, h.
	shim_webview_place: { args: [P, P, I32, I32, I32, I32], returns: I32 },
	// The same surface placed by four margins: the overlay allocates box minus margins, so a
	// resize re-resolves it with no handler in C.
	shim_webview_place_insets: { args: [P, P, I32, I32, I32, I32], returns: I32 },
	// Hidden is not drawn and not hit-tested; the view stays alive.
	shim_webview_set_visible: { args: [P, I32], returns: I32 },
	// The allocation a placed widget received, so a proof can say the rectangle took: 0 width,
	// 1 height.
	shim_webview_allocated: { args: [P, I32], returns: I32 },
	shim_webview_requested: { args: [P, I32], returns: I32 },
	shim_webview_layout: { args: [P, I32], returns: I32 },
	shim_webview_parent: { args: [P], returns: P },
	shim_webview_host: { args: [P], returns: P },
	// The browser surface's reads and policy. `shim_webview_uri` answers a string WebKit owns, so
	// the buffer's lifetime is the view's, not the caller's.
	shim_webview_uri: { args: [P], returns: CS },
	shim_webview_is_loading: { args: [P], returns: I32 },
	shim_webview_can_back: { args: [P], returns: I32 },
	shim_webview_can_forward: { args: [P], returns: I32 },
	shim_webview_go_back: { args: [P], returns: I32 },
	shim_webview_go_forward: { args: [P], returns: I32 },
	shim_webview_close: { args: [P], returns: I32 },
	shim_browser_watch_popups: { args: [P], returns: I32 },
	shim_browser_deny_capture: { args: [P], returns: I32 },
	shim_browser_watch_nav: { args: [P], returns: I32 },
	shim_browser_set_sink: { args: [P], returns: V },
	shim_browser_set_decision_sink: { args: [P], returns: V },
	shim_browser_popups: { args: [], returns: I32 },
	shim_browser_popup_url: { args: [P, I32], returns: I32 },
	shim_browser_navigation_url: { args: [P, I32], returns: I32 },

	shim_window_api_ready: { args: [], returns: I32 },
	shim_window_api_missing: { args: [], returns: CS },
	shim_window_present: { args: [P], returns: I32 },
	shim_window_set_title: { args: [P, CS], returns: I32 },
	shim_window_title: { args: [P], returns: CS },
	shim_window_resize: { args: [P, I32, I32], returns: I32 },
	shim_window_size: { args: [P, P], returns: I32 },
	shim_window_placeable: { args: [], returns: I32 },
	shim_window_move: { args: [P, I32, I32], returns: I32 },
	shim_window_position: { args: [P, P], returns: I32 },
	shim_window_state: { args: [P], returns: I32 },
	shim_window_flag: { args: [P, I32, I32], returns: I32 },
	shim_window_keep_above: { args: [P, I32], returns: I32 },
	shim_window_set_decorated: { args: [P, I32], returns: I32 },
	shim_window_decorated: { args: [P], returns: I32 },
	shim_widget_set_opacity: { args: [P, FFIType.f64], returns: I32 },
	shim_widget_opacity: { args: [P], returns: FFIType.f64 },

	shim_screen_ready: { args: [], returns: I32 },
	shim_screen_count: { args: [], returns: I32 },
	shim_screen_info: { args: [I32, P], returns: I32 },

	// The three namespaces a normal app reaches first: `80`–`82`, resolved lazily.
	shim_clipboard_ready: { args: [], returns: I32 },
	shim_clipboard_read: { args: [P, I32], returns: I32 },
	shim_clipboard_write: { args: [CS, I32], returns: I32 },
	shim_opener_ready: { args: [], returns: I32 },
	shim_opener_open_path: { args: [CS, I32], returns: I32 },
	shim_opener_open_url: { args: [CS, I32], returns: I32 },
	shim_opener_reason_text: { args: [], returns: CS },
	shim_os_locale_ready: { args: [], returns: I32 },
	shim_os_locale: { args: [], returns: CS },

	shim_keyring_open: { args: [], returns: I32 },
	shim_keyring_set: { args: [CS, CS, CS], returns: I32 },
	shim_keyring_get: { args: [CS, CS, P], returns: CS },
	shim_keyring_delete: { args: [CS, CS], returns: I32 },

	shim_dialog_ready: { args: [], returns: I32 },
	shim_dialog_missing: { args: [], returns: CS },
	shim_dialog_open: { args: [CS, CS, I32, I32, P], returns: I32 },
	shim_dialog_save: { args: [CS, CS, CS, P], returns: I32 },
	shim_dialog_status: { args: [], returns: I32 },
	shim_dialog_count: { args: [], returns: I32 },
	shim_dialog_path: { args: [I32], returns: CS },
	shim_dialog_cancel: { args: [], returns: I32 },
	shim_dialog_release: { args: [], returns: V },

	shim_webview_title: { args: [P], returns: CS },
	// Keyed by the view: two webviews in one window answer for themselves.
	shim_webview_load_state: { args: [P], returns: I32 },
	shim_webview_load_text: { args: [P], returns: CS },
	shim_webview_eval: { args: [P, CS], returns: I32 },
	shim_webview_eval_state: { args: [P], returns: I32 },
	shim_webview_eval_text: { args: [P], returns: CS },

	// The page's own render through WebKitGTK's async snapshot. Lengths and pixel counts are C
	// `long` (i64); JS wraps them with Number() before using them.
	shim_snapshot_ready: { args: [], returns: I32 },
	shim_snapshot_take: { args: [P], returns: I32 },
	// The take's generation and the generation that published the current result. JS compares
	// them so a callback from a timed-out take cannot answer a later capture.
	shim_snapshot_generation: { args: [], returns: I64 },
	shim_snapshot_result_generation: { args: [], returns: I64 },
	shim_snapshot_state: { args: [], returns: I32 },
	shim_snapshot_failure: { args: [], returns: CS },
	shim_snapshot_width: { args: [], returns: I64 },
	shim_snapshot_height: { args: [], returns: I64 },
	shim_snapshot_scale: { args: [], returns: FFIType.f64 },
	shim_snapshot_length: { args: [], returns: I64 },
	shim_snapshot_read: { args: [I64, P, I64], returns: I64 },
};
