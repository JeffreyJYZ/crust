/**
 * The deep-link C unit. Split out of `deep-link.ts` when that file hit
 * the 200-line cap: compilation, content hashing and the FFI symbol table are a
 * responsibility of their own, and only the adapter/argv code stays behind.
 * The lifecycle callbacks live in the same unit (`shim/lifecycle.c`
 * concatenated after `shim/deeplink.c`), so there is one delegate and one
 * compile, not two.
 */
import { FFIType } from "bun:ffi";

import deepLinkSource from "./shim/deeplink.c" with { type: "text" };
import lifecycleSource from "./shim/lifecycle.c" with { type: "text" };
import { loadUnit, nativeUnit } from "./native-unit.ts";

const P = FFIType.ptr;
const I32 = FFIType.i32;
const I64 = FFIType.i64;
const V = FFIType.void;

export interface DeepLinkUnit {
	symbols: {
		crust_deeplink_install: () => number;
		crust_deeplink_last: (dst: number, cap: number) => number;
		crust_deeplink_clear: () => void;
		crust_deeplink_argv: (argc: number, argv: number) => number;
		crust_lifecycle_take: () => number;
		crust_lifecycle_settle: () => number;
		crust_lifecycle_immediate: () => void;
	};
}

/** The source, flags and symbols both routes share: the build compiles it, the fallback too. */
export const DEEP_LINK_UNIT = nativeUnit({
	name: "deep-link",
	source: `${deepLinkSource}\n${lifecycleSource}`,
	flags: ["-framework", "AppKit", "-framework", "Foundation"],
	symbols: {
		crust_deeplink_install: { args: [], returns: I32 },
		crust_deeplink_last: { args: [P, I64], returns: I64 },
		crust_deeplink_clear: { args: [], returns: V },
		crust_deeplink_argv: { args: [I32, P], returns: I32 },
		crust_lifecycle_take: { args: [], returns: I32 },
		crust_lifecycle_settle: { args: [], returns: I32 },
		crust_lifecycle_immediate: { args: [], returns: V },
	},
});

let unitOnce: DeepLinkUnit | undefined;

/** Load at most once per process; a prebuilt library when one is present, else `cc()`. */
export function deepLinkUnit(): DeepLinkUnit {
	if (process.platform !== "darwin") {
		throw new Error(`crust: deep links need AppKit, and this is ${process.platform}`);
	}
	return (unitOnce ??= loadUnit<DeepLinkUnit>(DEEP_LINK_UNIT));
}
