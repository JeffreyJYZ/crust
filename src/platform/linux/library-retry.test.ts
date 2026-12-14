/**
 * S1/S21, a failed library open must leave no pointer behind.
 *
 * `shim_close_libraries` used to clear the two `dlopen` handles and leave every resolved function
 * pointer live. A retry that opened only one library re-ran some resolvers and not others, so a
 * pointer written by the failed attempt still named the unloaded image, and the only guard was
 * `shim_ready`, which no resolve path re-read.
 *
 * The C cannot run here (no GTK, no WebKit), so this derives the complete set from the resolver
 * bodies themselves, not from a hand-written list: every `shim_sym_or_null` assignment, every
 * `shim_sym(..., (void **)&slot)` slot, every `API(field, …)` macro field and every dialog
 * `shim_dlg_bind` slot must be named by the reset function that closes its part. If one moves
 * between parts the mapping is stated here, so the test proves the mapping rather than a guess.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "shim");
const part = (name: string): string => readFileSync(join(DIR, name), "utf8");

const PRELUDE = part("10_prelude.c");

/**
 * One function body, from its signature to the closing brace that ends it: the first `}` at column 0
 * after the opening brace. A resolver's own close is at column 0; its nested blocks are indented.
 */
function body(source: string, signature: string): string {
	const at = source.indexOf(signature);
	if (at < 0) return "";
	const open = source.indexOf("{", at);
	const rest = source.slice(open);
	const close = rest.search(/\n\}/);
	return close < 0 ? source.slice(at) : rest.slice(0, close);
}

/** Every pointer a resolver body can write, in whatever syntax that part uses. */
function assignedPointers(resolver: string): string[] {
	const names: string[] = [];
	const add = (name: string): void => {
		if (!names.includes(name)) names.push(name);
	};
	// A sym_or_null assignment, including ones whose cast and call wrap onto the next line: walk
	// backwards from each call to the `=` that feeds it.
	for (const m of resolver.matchAll(/shim_sym_or_null\(/g)) {
		const before = resolver.slice(0, m.index);
		const eq = before.lastIndexOf("=");
		if (eq < 0) continue;
		const lhs = before.slice(0, eq).match(/(shim_[a-z0-9_]+|api_[a-z0-9_]+)\s*$/);
		if (lhs) add(lhs[1] as string);
	}
	// A shim_sym slot takes the pointer by address, as `(void **)&slot`.
	for (const m of resolver.matchAll(/shim_sym\([^;]*?&(shim_[a-z0-9_]+)/g)) add(m[1] as string);
	for (const m of resolver.matchAll(/API\((api_[a-z0-9_]+),/g)) add(m[1] as string);
	for (const m of resolver.matchAll(
		/shim_dlg_bind\([^,]+,[^,]+,\s*\(void\s*\*\*\)\s*&(shim_[a-z0-9_]+)\)/g,
	))
		add(m[1] as string);
	return names;
}

/**
 * The complete map, derived from the resolver bodies: part → resolver signatures → reset. A pointer
 * may be resolved in one part and reset in another only when the declaration lives there:
 * `shim_core_g_free` is declared in `10_prelude.c`, resolved lazily by both `80_clipboard.c` and
 * `81_opener.c`, and both resets clear it. That is stated in `crossPart` below and asserted.
 */
const PARTS: Array<{ file: string; resolvers: string[]; reset: string }> = [
	{
		file: "30_webview.c",
		resolvers: ["int shim_webkit_resolve(void)"],
		reset: "void shim_webkit_reset(void)",
	},
	{
		file: "31_browser.c",
		resolvers: ["static void shim_browser_resolve(void)"],
		reset: "void shim_browser_reset(void)",
	},
	{
		file: "40_window.c",
		resolvers: ["int shim_gtk_resolve(void)"],
		reset: "void shim_gtk_reset(void)",
	},
	{
		file: "41_container.c",
		resolvers: [
			"int shim_container_resolve(void)",
			"static void shim_container_resolve_reads(void)",
		],
		reset: "void shim_container_reset(void)",
	},
	{
		file: "45_window_api.c",
		resolvers: ["static int api_resolve(void)"],
		reset: "void shim_window_api_reset(void)",
	},
	{
		file: "50_pump.c",
		resolvers: ["int shim_pump_resolve(void)"],
		reset: "void shim_pump_reset(void)",
	},
	{
		file: "60_screen.c",
		resolvers: ["static void shim_screen_resolve(void)"],
		reset: "void shim_screen_reset(void)",
	},
	{
		file: "80_clipboard.c",
		resolvers: ["static void shim_clipboard_resolve(void)"],
		reset: "void shim_clipboard_reset(void)",
	},
	{
		file: "81_opener.c",
		resolvers: ["static void shim_opener_resolve(void)"],
		reset: "void shim_opener_reset(void)",
	},
	{
		file: "82_osinfo.c",
		resolvers: ["static void shim_os_resolve(void)"],
		reset: "void shim_os_reset(void)",
	},
	{
		file: "83_dialog.c",
		resolvers: ["int shim_dialog_ready(void)"],
		reset: "void shim_dlg_reset(void)",
	},
	{
		file: "90_snapshot.c",
		resolvers: ["static int shim_snapshot_resolve(void)"],
		reset: "void shim_snapshot_reset(void)",
	},
];

/** Pointer resolved in one part, zeroed in another. Both sides are declared here on purpose. */
const CROSS_PART = ["shim_core_g_free"];

describe("a failed open leaves no pointer behind", () => {
	test("the prelude resets every part before it closes the handles", () => {
		const close = body(PRELUDE, "static void shim_close_libraries(void)");
		for (const item of PARTS) {
			const reset = item.reset
				.replace(/^(static )?(?:int|void) /, "")
				.replace(/\(void\)$/, "()");
			expect(close).toContain(`${reset};`);
		}
		// The handles go last, so no reset can call into a library that is already gone.
		expect(close.indexOf("shim_container_reset();")).toBeLessThan(close.indexOf("dlclose"));
	});

	test("every pointer derived from a resolver is zeroed by its part's reset", () => {
		let derived = 0;
		for (const item of PARTS) {
			const source = part(item.file);
			const names: string[] = [];
			for (const resolver of item.resolvers)
				names.push(...assignedPointers(body(source, resolver)));
			const resetBody = body(source, item.reset);
			expect(names.length).toBeGreaterThan(0);
			derived += names.length;
			for (const name of names) {
				if (CROSS_PART.includes(name)) {
					expect(resetBody).toContain(`${name} = 0;`);
					continue;
				}
				expect(resetBody).toContain(`${name} = 0;`);
			}
		}
		// Recorded so a silent drop of a whole resolver is a failure, not a smaller test.
		expect(derived).toBeGreaterThanOrEqual(100);
	});

	test("the one cross-part pointer is declared in the prelude and zeroed by both resolvers' parts", () => {
		expect(PRELUDE).toContain("static void (*shim_core_g_free)(void *block);");
		expect(body(part("80_clipboard.c"), "void shim_clipboard_reset(void)")).toContain(
			"shim_core_g_free = 0;",
		);
		expect(body(part("81_opener.c"), "void shim_opener_reset(void)")).toContain(
			"shim_core_g_free = 0;",
		);
	});
});
