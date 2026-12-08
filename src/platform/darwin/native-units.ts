/**
 * Every darwin C unit the launch path loads beside the main shim. `build-native` compiles
 * them into the one prebuilt library and the runtime loads each lazily through
 * `native-unit.ts`; keeping the list here means a new unit is added in one place.
 */
import { CRASH_UNIT } from "./crash.ts";
import { DEEP_LINK_UNIT } from "./deep-link-unit.ts";
import { FIND_UNIT } from "./find-unit.ts";
import { MEDIA_CAPTURE_UNIT } from "./media-capture-ffi.ts";
import { MENU_UNIT } from "./menu-ffi.ts";
import { NETWORK_UNIT } from "./network-ffi.ts";
import { NAVIGATION_UNIT } from "./navigation-unit.ts";
import { STATUS_BAR_UNIT } from "./status-bar-ffi.ts";
import type { NativeUnitSpec } from "./native-unit.ts";

export const NATIVE_UNITS: readonly NativeUnitSpec[] = [
	MENU_UNIT,
	STATUS_BAR_UNIT,
	FIND_UNIT,
	NAVIGATION_UNIT,
	MEDIA_CAPTURE_UNIT,
	NETWORK_UNIT,
	DEEP_LINK_UNIT,
	CRASH_UNIT,
];
