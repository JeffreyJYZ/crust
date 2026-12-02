/** The `sidecar` config section only narrows inheritance; the binaries come from `build.sidecars`. */

import { validateEnvPassthrough } from "./validate-env-passthrough.ts";
import type { Validator } from "./validator.ts";

export const SIDECAR_KEYS = ["envPassthrough"] as const;

export function validateSidecar(v: Validator, value: unknown): void {
	if (value === undefined) return;
	const sidecar = v.object("sidecar", value);
	if (!sidecar) return;
	v.only(sidecar, "sidecar", SIDECAR_KEYS);
	validateEnvPassthrough(v, sidecar, "sidecar");
}
