/**
 * Compile the network C unit, once per process. It is two parts and ONE translation unit  -
 * `shim/network.c` (the handler class, the decision, the registration) and
 * `shim/network_serve.c` (the byte serving, which uses the first part's statics), joined the
 * way `navigation-unit.ts` joins its halves. The source travels inside the binary as text,
 * because a compiled binary has no readable `import.meta.dir`.
 */

import { FFIType } from "bun:ffi";

import handler from "./shim/network.c" with { type: "text" };
import serve from "./shim/network_serve.c" with { type: "text" };
import { loadUnit, nativeUnit } from "./native-unit.ts";

/** The two parts as one translation unit. */
export const networkSource = [handler, serve].join("\n");

const P = FFIType.ptr;
const I32 = FFIType.i32;
const I64 = FFIType.i64;

export interface NetworkUnit {
	symbols: {
		net_abi: () => number;
		net_install: (
			configuration: number,
			bytes: number,
			length: number,
			decide: number,
			fill: number,
		) => number;
		net_installed: () => number;
		/** The URL of the current decision, as a byte range into a caller-owned buffer. */
		net_url: (dst: number, cap: number) => number;
		/** Bytes delivered through the scheme since launch, and how many tasks answered. */
		net_served: () => number;
		net_tasks: () => number;
	};
}

/** The source, flags and symbols both routes share: the build compiles it, the fallback too. */
export const NETWORK_UNIT = nativeUnit({
	name: "network",
	source: networkSource,
	flags: ["-framework", "AppKit", "-framework", "Foundation", "-framework", "WebKit"],
	symbols: {
		net_abi: { args: [], returns: I32 },
		net_install: { args: [P, P, I64, P, P], returns: I32 },
		net_installed: { args: [], returns: I32 },
		net_url: { args: [P, I32], returns: I32 },
		net_served: { args: [], returns: I64 },
		net_tasks: { args: [], returns: I32 },
	},
});

let unitOnce: NetworkUnit | undefined;

/** Load at most once per process; a prebuilt library when one is present, else `cc()`. */
export function networkUnit(): NetworkUnit {
	return (unitOnce ??= loadUnit<NetworkUnit>(NETWORK_UNIT));
}
