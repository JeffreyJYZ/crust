/**
 * The `keychain` plugin for whichever platform is running, split out of `runtime-plugins.ts` when that
 * file passed the 200-line cap.
 *
 * macOS answers with `Security.framework`, Windows with `advapi32`, and Linux with libsecret's
 * synchronous API over the dlopen'd C shim, no GLib main loop is needed because libsecret spins its
 * own for `*_sync`. An unrecognised platform gets the plugin with no adapter, so each command refuses
 * by name instead of the name being unknown; a plaintext file called secure is the one lie worse.
 *
 * The plugin is deferred: a launch reads no credential store and loads no shim, and the first
 * `keychain.*` call builds the one its own platform has, in the same turn.
 */

import type { PluginDefinition } from "@/plugins";
import { lazyPlugin } from "./plugins/lazy.ts";

/** The platform's own credential store, or the honest refusal when it has none. */
export function platformKeychainPlugin(): PluginDefinition {
	return lazyPlugin("keychain", () => {
		const { createKeychainPlugin } =
			require("./plugins/keychain.ts") as typeof import("./plugins/keychain.ts");
		if (process.platform === "win32") {
			const { windowsKeychainAdapter } =
				require("./platform/windows/keychain.ts") as typeof import("./platform/windows/keychain.ts");
			return createKeychainPlugin(windowsKeychainAdapter());
		}
		if (process.platform === "darwin") {
			const { darwinKeychainAdapter } =
				require("./platform/darwin/keychain.ts") as typeof import("./platform/darwin/keychain.ts");
			return createKeychainPlugin(darwinKeychainAdapter());
		}
		if (process.platform === "linux") {
			const { linuxKeychainAdapter } =
				require("./platform/linux/keychain.ts") as typeof import("./platform/linux/keychain.ts");
			return createKeychainPlugin(linuxKeychainAdapter());
		}
		return createKeychainPlugin();
	});
}
