/**
 * The media-capture unit's C boundary: `shim/media_capture.c` loaded from the prebuilt shim
 * library when one is present, else compiled by `cc()` with AppKit, Foundation and WebKit
 * linked by name. It is its own unit rather than a part of the shared shim for the same reason
 * `find` is: it installs a runtime `WKUIDelegate`, and the statics that remember the grant
 * belong to one translation unit, not to every window's code.
 *
 * A compiled binary cannot read `import.meta.dir`, so the C travels inside it as text and is
 * materialised before `cc()` sees it, the device `dock-ffi.ts` uses.
 */

import { FFIType } from "bun:ffi";

import mediaPart from "./shim/media_capture.c" with { type: "text" };
import { loadUnit, nativeUnit } from "./native-unit.ts";

export const mediaCaptureSource = mediaPart;

const P = FFIType.ptr;
const I32 = FFIType.i32;

/** The exports, as `bun:ffi` hands them back. */
export interface MediaCaptureNative {
	symbols: {
		shim_media_capture_install: (web: number, grant: number) => number;
		shim_media_capture_installed: (web: number) => number;
	};
}

/** The source, flags and symbols both routes share: the build compiles it, the fallback too. */
export const MEDIA_CAPTURE_UNIT = nativeUnit({
	name: "media-capture",
	source: mediaCaptureSource,
	flags: ["-framework", "AppKit", "-framework", "Foundation", "-framework", "WebKit"],
	symbols: {
		shim_media_capture_install: { args: [P, I32], returns: I32 },
		shim_media_capture_installed: { args: [P], returns: I32 },
	},
});

let unitOnce: MediaCaptureNative | undefined;

/** Load at most once per process; a prebuilt library when one is present, else `cc()`. */
export function mediaCaptureUnit(): MediaCaptureNative {
	return (unitOnce ??= loadUnit<MediaCaptureNative>(MEDIA_CAPTURE_UNIT));
}
