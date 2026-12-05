/**
 * The `get_CoreWebView2` failure arm, **executed**.
 *
 * `42_webview.c` stores the new controller in the surface and then releases it when
 * `get_CoreWebView2` refuses. Left as shipped, the slot kept pointing at that object after its owned
 * reference was dropped, so a later `shim_webview_close` or a reused slot released it a second time  - 
 * a use-after-free that shows up as a rare crash on a slow machine.
 *
 * The real `41_surfaces.c` and the real `shim_webview_bind` body (sliced from `42_webview.c`, never
 * retyped) are compiled against a fake vtable, and every AddRef/Release is counted.
 */

import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readShimPart } from "./shim-source.ts";
import { BIND_PROBE, BIND_STUB } from "./webview-bind-shim.ts";

/** One function body, from its signature to the closing brace on its own line. */
function body(source: string, signature: string): string {
	const at = source.indexOf(signature);
	if (at < 0) return "";
	const open = source.indexOf("{", at);
	return source.slice(at, source.indexOf("\n}", open) + 2);
}

function build(): Record<string, () => number> | undefined {
	const bind = body(readShimPart("42_webview.c"), "int shim_webview_bind(shim_h hwnd)");
	if (bind === "") return undefined;
	const source = `${BIND_STUB}\n${readShimPart("41_surfaces.c")}\n${bind}\n${BIND_PROBE}`;
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-bind-failure-${hash}.c`);
	if (!existsSync(path)) writeFileSync(path, source);
	const lib = cc({
		source: path,
		symbols: {
			probe_bind_fails: { args: [], returns: FFIType.i32 },
			probe_close_after_failure: { args: [], returns: FFIType.i32 },
			probe_reuse_after_failure: { args: [], returns: FFIType.i32 },
			probe_reuse_clears_web: { args: [], returns: FFIType.i32 },
			probe_bind_succeeds: { args: [], returns: FFIType.i32 },
			probe_eight_failures: { args: [], returns: FFIType.i32 },
			probe_bind_failure_frees_reservation: {
				args: [],
				returns: FFIType.i32,
			},
		},
	});
	return lib.symbols as unknown as Record<string, () => number>;
}

const unit: Record<string, () => number> = build() ?? {};

describe.skipIf(unit === undefined)("get_CoreWebView2 failure arm", () => {
	test("the slot is cleared before the reference is dropped", () => {
		expect(Number(unit.probe_bind_fails?.() ?? -1)).toBe(100);
	});

	test("a close after the failure does not release the controller again", () => {
		expect(Number(unit.probe_close_after_failure?.() ?? -1)).toBe(100);
	});

	test("a reused slot whose bind fails holds no dropped pointer", () => {
		expect(Number(unit.probe_reuse_after_failure?.() ?? -1)).toBe(100);
	});

	test("C1: the reused slot's old webview is cleared too, not just the controller", () => {
		expect(Number(unit.probe_reuse_clears_web?.() ?? -1)).toBe(100);
	});

	test("H2/H6: eight failed binds leave every slot free", () => {
		expect(Number(unit.probe_eight_failures?.() ?? -1)).toBe(100);
	});

	test("H2/H6: a failed bind gives its reservation back", () => {
		expect(Number(unit.probe_bind_failure_frees_reservation?.() ?? -1)).toBe(100);
	});

	test("the happy arm stores both objects and owns one reference to each", () => {
		expect(Number(unit.probe_bind_succeeds?.() ?? -1)).toBe(100);
	});
});
