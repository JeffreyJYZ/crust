/**
 * S1/S21 — a failed library open must leave no pointer behind.
 *
 * `shim_close_libraries` used to clear the two `dlopen` handles and leave every resolved function
 * pointer live. A retry that opened only one library re-ran some resolvers and not others, so a
 * pointer written by the failed attempt still named the unloaded image, and the only guard was
 * `shim_ready`, which no resolve path re-read.
 *
 * The C cannot run here (no GTK, no WebKit), so this pins the shape: every part that resolves
 * pointers exposes a `*_reset`, the prelude calls all four, and each reset zeroes the pointers its
 * own resolver writes. What only the GTK job can prove is that a real second `dlopen` after a
 * failure reaches a working panel.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "shim");
const part = (name: string): string => readFileSync(join(DIR, name), "utf8");

const PRELUDE = part("10_prelude.c");
const WEBVIEW = part("30_webview.c");
const WINDOW = part("40_window.c");
const PUMP = part("50_pump.c");
const CONTAINER = part("41_container.c");

/**
 * One function body, from its signature to the closing brace that ends it. The end is the first
 * `}` at column 0 after the opening brace: a resolver's own closing brace is at column 0, while a
 * nested block's is indented, so the first column-0 brace is the function's.
 */
function body(source: string, signature: string): string {
	const at = source.indexOf(signature);
	if (at < 0) return "";
	const open = source.indexOf("{", at);
	const rest = source.slice(open);
	const close = rest.search(/\n\}/);
	return close < 0 ? source.slice(at) : rest.slice(0, close);
}

/**
 * Every `shim_*` pointer a resolver writes, in either form: a direct assignment
 * (`shim_view_new = …`) or the address taken out of a `shim_sym` call
 * (`shim_sym(h, "gtk_window_new", (void **)&shim_window_new_fn)`). Both name a pointer the
 * resolver fills, and both must be zeroed by the matching reset.
 */
function assignedPointers(resolver: string): string[] {
	const names: string[] = [];
	const direct = /shim_[a-z0-9_]+\s*=(?!=)/g;
	let match: RegExpExecArray | null = direct.exec(resolver);
	while (match !== null) {
		const name = match[0].replace(/\s*=$/, "");
		if (!names.includes(name)) names.push(name);
		match = direct.exec(resolver);
	}
	const byAddress = /&(shim_[a-z0-9_]+)/g;
	match = byAddress.exec(resolver);
	while (match !== null) {
		if (!names.includes(match[1] as string)) names.push(match[1] as string);
		match = byAddress.exec(resolver);
	}
	return names;
}

describe("a failed open leaves no pointer behind", () => {
	test("the prelude resets every part before it closes the handles", () => {
		const close = body(PRELUDE, "static void shim_close_libraries(void)");
		expect(close).toContain("shim_container_reset();");
		expect(close).toContain("shim_webkit_reset();");
		expect(close).toContain("shim_gtk_reset();");
		expect(close).toContain("shim_pump_reset();");
		// The handles go last, so no reset can call into a library that is already gone.
		expect(close.indexOf("shim_container_reset();")).toBeLessThan(close.indexOf("dlclose"));
	});

	test("each part zeroes exactly the pointers its resolver writes", () => {
		const pairs: Array<[string, string, string]> = [
			["30_webview.c", "int shim_webkit_resolve(void)", "void shim_webkit_reset(void)"],
			["40_window.c", "int shim_gtk_resolve(void)", "void shim_gtk_reset(void)"],
			["50_pump.c", "int shim_pump_resolve(void)", "void shim_pump_reset(void)"],
			[
				"41_container.c",
				"int shim_container_resolve(void)",
				"void shim_container_reset(void)",
			],
		];
		for (const [file, resolve, reset] of pairs) {
			const source = part(file);
			const written = assignedPointers(body(source, resolve));
			// The container also binds lazily in a second helper; include it so nothing is missed.
			if (file === "41_container.c") {
				written.push(...assignedPointers(body(source, "static void shim_container_resolve_reads(void)")));
			}
			const resetBody = body(source, reset);
			expect(written.length).toBeGreaterThan(0);
			for (const name of written) {
				expect(resetBody).toContain(`${name} = 0;`);
			}
		}
	});
});