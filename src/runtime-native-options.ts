/**
 * The config-to-options translation `startApp` hands `nativePlugins`, in its own module so a test can
 * assert the hand-off without starting a bridge.
 *
 * This file exists because of a real defect: `sidecar.envPassthrough` was typed, validated and given a
 * factory, and the one production caller simply never passed the section, so the key was inert and the
 * suite stayed green (it built `nativePlugins` by hand instead). A section a plugin reads has to appear
 * here, and here is the only place it appears.
 */

import type { CrustConfig } from "@/config";
import type { NativePluginOptions } from "@/runtime-plugins.ts";

export function nativePluginOptions(config: CrustConfig): NativePluginOptions {
	return {
		shell: config.shell,
		// Same reason as `shell`: the plugin only ever sees its section through this object.
		sidecar: config.sidecar,
		updater: config.updater,
		fs: config.fs,
		app: config.app.id,
		pty: config.pty,
		preview: config.preview,
		browser: config.browser,
		// Read only by the open-capability warning, which must see the same table the bridge compiles.
		security: config.security,
	};
}
