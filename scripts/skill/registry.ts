/**
 * The live command surface, enumerated with no platform and no window.
 *
 * `nativePlugins(corePluginsFor(env), undefined, { app: "x" })` registers the full set: passing
 * `undefined` for the platform takes the non-Darwin branch, which still registers every namespace
 * under its own name with honest `not-implemented` answers. The table is therefore read from the
 * registry, never guessed from prose.
 *
 * `CRUST_TEST` is forced on because `testing` is a real namespace gated behind it, and the skill
 * documents it. Reading the ambient environment made the rendered table depend on who ran it:
 * `bun run skill:check` saw 34 namespaces and called the committed 35-entry table stale, while a
 * test run (which sets the flag) saw 35 and agreed with it.
 */
import { corePluginsFor } from "@/plugins/core.ts";
import { nativePlugins } from "@/runtime-plugins.ts";

export interface Namespace {
	name: string;
	commands: string[];
}

/** The environment the documented surface is read under: a test run, so `testing` is included. */
const documentedEnv = { ...process.env, CRUST_TEST: "1" };

/**
 * Commands keep their declared order, `Object.keys` preserves insertion order for string keys.
 * Only namespaces are sorted, so a registry edit cannot reshuffle the rendered rows.
 */
export async function registry(): Promise<Namespace[]> {
	const plugins = await nativePlugins(corePluginsFor(documentedEnv), undefined, { app: "x" });
	return plugins
		.map((plugin) => ({ name: plugin.name, commands: Object.keys(plugin.commands) }))
		.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
