/**
 * The three file-backed built-ins share one per-app data root. Split out of `runtime-plugins.ts`
 * at the 200-line cap so `store`, `database` and `stronghold` cannot drift into different
 * directories, the reason they are built here instead of left as bare core registrations.
 *
 * Each is built on first use rather than at launch: the root is captured now, the module and the
 * instance are not. An app that never touches its vault pays nothing for it, and a command that
 * does touch one still answers in the same turn, because `lazyPlugin` builds synchronously.
 */
import type { PluginDefinition } from "./plugins/define";
import { lazyPlugin } from "./plugins/lazy.ts";

export interface DataPlugins {
	store: PluginDefinition;
	database: PluginDefinition;
	stronghold: PluginDefinition;
}

/** The three instances for one app root, each built the first time a command names it. */
export function dataPlugins(root: string): DataPlugins {
	return {
		store: lazyPlugin("store", () =>
			(
				require("./plugins/store.ts") as typeof import("./plugins/store.ts")
			).createStorePlugin({ root }),
		),
		database: lazyPlugin("database", () =>
			(
				require("./plugins/database.ts") as typeof import("./plugins/database.ts")
			).createDatabasePlugin({ root }),
		),
		stronghold: lazyPlugin("stronghold", () =>
			(
				require("./plugins/stronghold.ts") as typeof import("./plugins/stronghold.ts")
			).createStrongholdPlugin({ root }),
		),
	};
}
