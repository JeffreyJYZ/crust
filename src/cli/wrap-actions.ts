/**
 * The capability list a scaffold grants, derived from the page the scaffold ships.
 *
 * This exists because the list was wrong by hand once: the page called
 * `browser.setBounds` and the config granted `open`, `navigate`, `state`, `close` and
 * `update`, so a built app refused the call that gives the surface its rectangle. It
 * built, it type-checked, and it failed at runtime — declaring `security` turns the
 * bridge deny-by-default, and a grant is checked per command, not per plugin.
 *
 * So the page is the source: every `window.crust.invoke("<plugin>", "<command>"` in the
 * template's JS becomes exactly one action, no more and no less. A new call cannot be
 * forgotten, and a stale grant cannot outlive the call that justified it.
 */

import type { CrustAsset } from "./assets.ts";

/**
 * Every action a page calls, in the bridge's own spelling.
 *
 * Two spellings reach the bridge and both are read:
 *
 * - `window.crust.invoke("fs", "readTextFile")` — the plugin form, travelling as
 *   `fs:readTextFile`.
 * - `invoke("greet", { … })` — the app form: `invoke` is a dispatcher, so the action is the
 *   command the `name` selects, `app:greet`, not the wire key `app:invoke`.
 *
 * A page may also wrap the bridge in its own helper (`call("browser", "open", …)`), so a
 * bare `call` with two string literals counts too. A call whose arguments are variables
 * (`invoke(plugin, command, args)`) names no action and is skipped — the helper's own
 * literal call sites are what the grant must cover.
 *
 * An optional type argument (`invoke<string>("greet", …)`) is part of the grammar.
 */
export function actionsIn(source: string): string[] {
	const found = new Set<string>();
	for (const match of source.matchAll(
		/\b(?:invoke|call)(?:<[^>]*>)?\s*\(\s*"([^"]+)"\s*(?:,\s*"([^"]+)")?/g,
	)) {
		const [, first, second] = match;
		if (first === undefined) continue;
		found.add(second === undefined ? `app:${first}` : `${first}:${second}`);
	}
	return [...found];
}

/** Page assets are the JS under `public/`; only those can call the bridge. */
function isPageScript(relative: string): boolean {
	return relative.startsWith("public/") && relative.endsWith(".js");
}

/** The plugin name of an action, which is the capability it belongs to. */
function pluginOf(action: string): string {
	return action.slice(0, action.indexOf(":"));
}

/**
 * The capability table for a template, as the config's `security.capabilities` body.
 *
 * Grouped by plugin, because a capability is named by the plugin it covers and a grant
 * names capabilities. Sorted, so the rendered config does not churn between scaffolds.
 */
export async function capabilitiesOf(assets: readonly CrustAsset[]): Promise<string> {
	return renderCapabilities(await actionsOf(assets));
}

/** Every action the template's pages call, as one sorted set. */
export async function actionsOf(assets: readonly CrustAsset[]): Promise<Set<string>> {
	const actions = new Set<string>();
	for (const asset of assets) {
		if (!isPageScript(asset.relative)) continue;
		const bytes = await asset.bytes();
		const source = Buffer.from(bytes).toString("utf8");
		for (const action of actionsIn(source)) actions.add(action);
	}
	return actions;
}

/** The capability table body for a set of actions. Exported separately so it is testable. */
export function renderCapabilities(actions: Iterable<string>): string {
	const byPlugin = new Map<string, string[]>();
	for (const action of [...actions].sort()) {
		const plugin = pluginOf(action);
		const list = byPlugin.get(plugin);
		if (list) list.push(action);
		else byPlugin.set(plugin, [action]);
	}
	const rows: string[] = [];
	for (const [plugin, list] of [...byPlugin].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
		// A one-command plugin stays on one line; a longer list gets one action per line.
		if (list.length === 1) {
			rows.push(`\t\t\t{ name: "${plugin}", actions: ["${list[0]}"] },`);
			continue;
		}
		rows.push(`\t\t\t{`);
		rows.push(`\t\t\t\tname: "${plugin}",`);
		rows.push(`\t\t\t\tactions: [`);
		for (const action of list) rows.push(`\t\t\t\t\t"${action}",`);
		rows.push(`\t\t\t\t],`);
		rows.push(`\t\t\t},`);
	}
	return rows.join("\n");
}

/**
 * The `grants` value for the same set: every capability the table declares, named once.
 *
 * A grant naming a capability that does not exist is a config error, so the two halves are
 * derived from one set and cannot disagree.
 */
export function grantNames(actions: Iterable<string>): string {
	const names = new Set<string>();
	for (const action of actions) names.add(pluginOf(action));
	// Quoted: the value is a JS array of strings, and an unquoted name is a reference.
	return [...names]
		.sort()
		.map((name) => `"${name}"`)
		.join(", ");
}
