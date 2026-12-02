/**
 * The four native fixes, pinned from their own source. No GTK, Secret Service or libnotify on this
 * host, so the C cannot run here: these assertions fail against the old source and stop each defect
 * from being reintroduced. What only a Linux desktop can prove is named in the report.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const part = (name: string): string => readFileSync(join(import.meta.dir, "shim", name), "utf8");
const KEYRING = part("70_keyring.c");
const DIALOG = part("83_dialog.c");
const DIALOG_CALLS = part("84_dialog_calls.c");
const NOTIFY = part("80_notify.c");
const TRAY = part("81_tray.c");

/** One function body, from its signature to the closing brace on its own line. */
function body(source: string, signature: string): string {
	const at = source.indexOf(signature);
	if (at < 0) return "";
	const open = source.indexOf("{", at);
	return source.slice(open, source.indexOf("\n}", open));
}

describe("keyring 64 KiB boundary", () => {
	test("the write refuses what the bounded read cannot return", () => {
		const set = body(KEYRING, "int shim_keyring_set(");
		expect(set).toContain("if (length >= SHIM_KEYRING_MAX)");
		expect(set).toContain('shim_set_error("secret is larger than the 64 KiB buffer"');
		const get = body(KEYRING, "const char *shim_keyring_get(");
		expect(get).toContain("i < SHIM_KEYRING_MAX - 1");
		expect(get).toContain("int truncated = value[i] != 0;");
	});

	test("delete clears directly, so an oversized entry from an older release can be removed", () => {
		const del = body(KEYRING, "int shim_keyring_delete(");
		expect(del).toContain("((fn_clear)shim_secret_clear)");
		expect(del).not.toContain("shim_keyring_get(");
	});
});

describe("notify and tray failed loads", () => {
	test("libnotify resolves every symbol before it declares success", () => {
		expect(NOTIFY).toContain("extern int dlclose(void *handle);");
		const load = body(NOTIFY, "int shim_notify_load(void)");
		expect(load).not.toContain("g_notify_state = -1");
		expect(load).not.toContain("return 0;");
		expect(load).toContain("if (!ok) return shim_notify_fail();");
		const fail = body(NOTIFY, "static int shim_notify_fail(void)");
		expect(fail).toContain("dlclose(g_notify); g_notify = 0;");
		expect(fail).toContain("g_notify_state = 0;");
		// No dlsym result may survive a dlclose and be called on a later attempt.
		expect(fail).toContain("notify_init = 0; notify_notification_new = 0;");
		expect(fail).toContain("g_object_unref = 0; g_error_free = 0;");
	});

	test("tray closes its handle on any missing symbol and retries later", () => {
		const load = body(TRAY, "int shim_tray_load(void)");
		expect(load).not.toContain("g_gtk_state = -1");
		expect(load).not.toContain("return 0;");
		expect(load).toContain("if (!ok) return shim_tray_fail();");
		const fail = body(TRAY, "static int shim_tray_fail(void)");
		expect(fail).toContain("dlclose(g_gtk);");
		expect(fail).toContain("g_gtk = 0;");
		expect(fail).toContain("g_gtk_state = 0;");
		expect(fail).toContain("g_signal_connect_data = 0; gtk_object_unref = 0;");
	});

	test("the first missing symbol keeps its name while the rest are probed", () => {
		expect(NOTIFY).toContain("if (!g_missing[0]) shim_copy(g_missing, 64, name);");
	});
});

describe("multi-file selection", () => {
	test("every GLib name is freed, including those past the 16-path cap", () => {
		const collect = body(DIALOG, "static void shim_dlg_collect(void *dialog)");
		expect(collect).toContain("while (node) {");
		expect(collect).not.toContain("while (node && g_dlg_count < SHIM_DIALOG_MAX)");
		expect(collect).toContain("if (g_dlg_count < SHIM_DIALOG_MAX) {");
		const guard = collect.indexOf("if (g_dlg_count < SHIM_DIALOG_MAX) {");
		const free = collect.indexOf("if (shim_dlg_free) shim_dlg_free(name);");
		expect(free).toBeGreaterThan(guard);
	});
});

describe("dialog answer integrity", () => {
	test("a busy start refuses before it can release a live chooser", () => {
		const start = body(DIALOG_CALLS, "static int shim_dlg_start(");
		const busy = start.indexOf("return -4;");
		const release = start.indexOf("shim_dialog_release();");
		expect(busy).toBeGreaterThan(-1);
		expect(release).toBeGreaterThan(busy);
	});

	test("release destroys and unreferences the referenced GObject", () => {
		const release = body(DIALOG_CALLS, "void shim_dialog_release(void)");
		expect(release).toContain("shim_dlg_destroy(g_dlg_dialog)");
		expect(release).toContain("shim_dlg_object_unref(g_dlg_dialog)");
		expect(release.indexOf("shim_dlg_object_unref")).toBeLessThan(
			release.indexOf("g_dlg_dialog = 0;"),
		);
	});

	test("a cut path is flagged and reported as a negative count", () => {
		const copy = body(DIALOG, "static int shim_dlg_copy(");
		expect(copy).toContain("return src[i] != 0;");
		const collect = body(DIALOG, "static void shim_dlg_collect(void *dialog)");
		expect(collect).toContain(
			"if (shim_dlg_copy(name, g_dlg_paths[g_dlg_count])) g_dlg_truncated = 1;",
		);
		expect(DIALOG_CALLS).toContain("return g_dlg_truncated ? -1 : g_dlg_count;");
	});

	test("a name past the 16-path cap also flags the answer as partial", () => {
		const collect = body(DIALOG, "static void shim_dlg_collect(void *dialog)");
		// The old walk simply skipped every name past the cap, so a 17-file multi-select counted 16
		// and read as the whole pick. The cap now sets the same flag a cut path does.
		const at = collect.indexOf("} else {");
		expect(at).toBeGreaterThan(-1);
		expect(collect.slice(at)).toContain("g_dlg_truncated = 1;");
	});
});
