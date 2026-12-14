/**
 * The compiled half of `testing.clickWindow`: one `cc()` unit that builds an NSEvent and posts it
 * through the window's own `sendEvent:`. Compiled lazily, so importing the plugin costs nothing.
 */

import { cc, FFIType } from "bun:ffi";
import { materialiseNativeSource } from "@/native-source.ts";
import source from "./testing-click.c" with { type: "text" };

const P = FFIType.ptr;
const I32 = FFIType.i32;
const F64 = FFIType.f64;

/** The two exports, as `bun:ffi` hands them back. */
export interface ClickNative {
	crust_click_available: (web: number) => number;
	crust_click_hit_test: (web: number, x: number, y: number) => number;
	crust_click_is_key: (web: number) => number;
	crust_click_make_key: (web: number) => number;
	crust_click_post: (web: number, x: number, y: number) => number;
}

let library: ClickNative | undefined;

/** Compile once per process from a private per-user cache, never a planted /tmp path. */
export function darwinClickNative(): ClickNative {
	if (library) return library;
	const path = materialiseNativeSource("crust-click", source);
	library = cc({
		source: path,
		flags: ["-framework", "AppKit", "-framework", "Foundation"],
		symbols: {
			crust_click_available: { args: [P], returns: I32 },
			crust_click_hit_test: { args: [P, F64, F64], returns: P },
			crust_click_is_key: { args: [P], returns: I32 },
			crust_click_make_key: { args: [P], returns: I32 },
			crust_click_post: { args: [P, F64, F64], returns: I32 },
		},
	}).symbols as unknown as ClickNative;
	return library;
}
