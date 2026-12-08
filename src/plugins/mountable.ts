/**
 * The names a project may not claim with `app.use`, and the check that enforces them. Split out of
 * `app-loop.ts` so the reserved set lives beside the registry rules it protects; `app-loop` still
 * re-exports both, so callers keep their imports.
 */

import { APP_NAMESPACE } from "../app-types.ts";
import { CrustError } from "../bridge/errors";
import { definePlugin, type PluginDefinition } from "./define.ts";

/**
 * The core plugin names, spelled out instead of read from `corePlugins`: importing `core.ts` (and
 * `window.ts`) evaluates six plugin modules and their whole dependency graph in every process that
 * imports `app-loop`, before an app has mounted anything. A test pins that `corePluginsFor` adds no
 * name this list misses, so a new core plugin cannot leave a namespace unreserved.
 */
const CORE_NAMES = ["fs", "dialog", "notification", "tray", "autostart", "logging"] as const;

/** The window plugin's namespace, also pinned by that test against `windowPlugin.name`. */
const WINDOW_NAME = "window";

/** The environment the `testing` namespace's gate reads; a parameter so the test can vary it. */
export type ReservedEnv = Record<string, string | undefined>;

/**
 * Every name `startApp` may register before a project's own plugins, not just the core four. The
 * list is a superset on purpose: `pty` and `updater` are conditional, and a name reserved on a
 * build that omits them still must not be claimed by a project plugin on one that includes them.
 * These are all namespaces in the one bridge handler table; `PluginRegistry.register()` throws on
 * a duplicate, so a collision left to startup used to surface from `app.run()` rather than from
 * the `app.use()` call that promised to refuse it.
 *
 * A function, not only the constant, so the set can be built for an environment: `testing` is a
 * core plugin only under `CRUST_TEST=1`, and the literal names above are the rest of what
 * `corePlugins` would have contributed.
 */
export function reservedPluginNames(env: ReservedEnv = process.env): ReadonlySet<string> {
	return new Set([
		APP_NAMESPACE,
		WINDOW_NAME,
		...CORE_NAMES,
		...(env.CRUST_TEST === "1" ? ["testing"] : []),
		// Built by the runtime with this app's data root or a native adapter rather than kept in
		// `corePlugins`, but every one is still a built-in namespace.
		"stronghold",
		"clipboard",
		"opener",
		"os",
		"shortcut",
		"window-state",
		"positioner",
		"screen",
		"menu",
		"theme",
		"dock",
		"power",
		"accessibility",
		"navigation",
		"findinpage",
		"downloads",
		"network",
		"crash-reporter",
		"i18n",
		"keychain",
		"deep-link",
		"store",
		"database",
		"shell",
		"sidecar",
		"updater",
		"preview",
		"browser",
		"pty",
		"single-instance",
	]);
}

/** This process's reserved set, built once at import from names alone. */
export const RESERVED_PLUGIN_NAMES: ReadonlySet<string> = reservedPluginNames();

/**
 * Check that a project plugin may be mounted, and freeze it the way `definePlugin` would. The name
 * is a namespace and must be unused (a duplicate, a built-in or the reserved `app` is refused,
 * never shadowed), and the mount must happen before `run()`, which the caller checks because it
 * owns the started flag.
 */
export function mountable(
	plugin: PluginDefinition,
	mounted: ReadonlyMap<string, PluginDefinition>,
): PluginDefinition {
	if (typeof plugin !== "object" || plugin === null)
		throw new CrustError(
			"bad-request",
			"app.use: not a plugin definition (expected { name, commands })",
		);

	const definition = definePlugin(plugin);
	const name = definition.name;
	if (name === APP_NAMESPACE) {
		throw new CrustError("bad-request", `app.use: "${name}" is the reserved app namespace`);
	}
	if (RESERVED_PLUGIN_NAMES.has(name)) {
		throw new CrustError(
			"bad-request",
			`app.use: "${name}" is a built-in plugin, a name is a namespace, so pick another`,
		);
	}
	if (mounted.has(name)) {
		throw new CrustError("bad-request", `app.use: plugin "${name}" is already mounted`);
	}
	return definition;
}
