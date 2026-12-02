/**
 * Translate the `shell` and `sidecar` config sections into the options their plugins take.
 * Kept beside `runtime-plugins.ts` so its factory table stays a list of plugins, not a second
 * config reader; both sections are host-owned, so no page-supplied `env` is enabled here.
 */

import type { ShellConfig, SidecarConfig } from "@/config";
import type { ShellOptions } from "@/plugins/shell";
import type { SidecarOptions } from "@/plugins/sidecar";

export function shellPluginOptions(shell?: ShellConfig): ShellOptions {
	return {
		allow: shell?.allow,
		cwdRoot: shell?.cwdRoot,
		envPassthrough: shell?.envPassthrough,
	};
}

export function sidecarPluginOptions(sidecar?: SidecarConfig): SidecarOptions {
	return { envPassthrough: sidecar?.envPassthrough };
}
