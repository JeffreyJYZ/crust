/**
 * Platform support for every namespace.command crust registers today, derived from the plugin
 * definitions and the platform wiring, never from a docs page. `partial` is a command that works on
 * a platform where a sibling command of the same namespace refuses; the report then names which
 * commands work through `commandSupport`. A command that itself refuses is always `none`.
 */
import * as plugins from "@/plugins";
import type { PluginDefinition } from "@/plugins/define";
import { createBrowserPlugin } from "@/plugins/browser";
import { createSidecarPlugin } from "@/plugins/sidecar";
import { deepLink } from "@/plugins/deep-link";
import { testingPlugin } from "@/plugins/testing";
import { createAppNamespacePlugin } from "@/runtime-app-namespace";

export type Support = "real" | "partial" | "none" | "unknown";

/** The three platforms crust ships a native layer for. Anything else is `unknown`, never guessed. */
const KNOWN = new Set<NodeJS.Platform>(["darwin", "win32", "linux"]);

/** The barrel's own definitions, so a new exported plugin reaches the report without an edit here. */
const isDefinition = (value: unknown): value is PluginDefinition => {
	const candidate = value as Partial<PluginDefinition> | undefined;
	return (
		typeof candidate?.name === "string" &&
		typeof candidate.commands === "object" &&
		candidate.commands !== null
	);
};

const definitions: readonly PluginDefinition[] = [
	...(Object.values(plugins).filter(isDefinition) as PluginDefinition[]),
	deepLink.plugin,
	plugins.createShellPlugin({}),
	createSidecarPlugin({}),
	createBrowserPlugin(undefined),
	plugins.createPreviewPlugin({}),
	plugins.createPtyPlugin({}, "darwin"),
	createAppNamespacePlugin(),
	testingPlugin,
	plugins.createPerfPlugin(),
];

const byName = new Map(definitions.map((plugin) => [plugin.name, plugin]));
const commandsOf = new Map(
	[...byName].map(([name, plugin]) => [name, Object.keys(plugin.commands) as readonly string[]]),
);

/**
 * Namespaces whose adapter exists only on macOS. `window` and `window-state` count as adapted on
 * every shipped platform: Linux and Windows wire their own in `runtime-plugins-other.ts`, and a
 * launch without an attached platform is not a shipped app. Config-gated namespaces (`pty` needs a
 * section, `testing` a test run, `perf` an app plugin) are listed because a report must name them.
 */
const BARE_ON: Readonly<Record<string, string>> = {
	accessibility: "win32 linux",
	"crash-reporter": "win32 linux",
	dock: "win32 linux",
	downloads: "win32 linux",
	findinpage: "win32 linux",
	i18n: "win32 linux",
	menu: "win32 linux",
	navigation: "win32 linux",
	network: "win32 linux",
	positioner: "linux",
	power: "win32 linux",
	shortcut: "win32 linux",
	theme: "win32 linux",
};

/** Commands that refuse on every platform, even with the namespace's adapter mounted. */
const NONE_EVERYWHERE: Readonly<Record<string, string>> = {
	"deep-link": "scheme",
	findinpage: "clear",
	notification: "requestPermission",
};

/** Commands that refuse on a platform even when the namespace itself is adapted there. */
const NONE_ON: Readonly<Record<string, string>> = {
	"browser.capture": "win32 linux",
	"preview.hide": "win32 linux",
	"preview.show": "win32 linux",
	"testing.hold": "win32 linux",
	"testing.release": "win32 linux",
	"updater.install": "win32 linux",
	"updater.relaunch": "win32 linux",
	"window.capture": "win32",
};

/** Commands that work even where the rest of their namespace has no adapter. */
const REAL_ON_BARE: Readonly<Record<string, string>> = {
	"crash-reporter.configure": "darwin win32 linux",
};

const has = (list: string | undefined, item: string): boolean =>
	list?.split(" ").includes(item) === true;

/** Every namespace crust registers today, sorted, so a report can say "no crust equivalent". */
export function namespaces(): string[] {
	return [...byName.keys()].sort();
}

/** Command names of one registered namespace, or an empty list when the registry says nothing. */
export function commands(namespace: string): string[] {
	return [...(commandsOf.get(namespace) ?? [])];
}

function refuses(namespace: string, command: string, platform: NodeJS.Platform): boolean {
	if (has(NONE_EVERYWHERE[namespace], command)) return true;
	if (has(NONE_ON[`${namespace}.${command}`], platform)) return true;
	if (has(REAL_ON_BARE[`${namespace}.${command}`], platform)) return false;
	return has(BARE_ON[namespace], platform);
}

/** Which commands of one namespace work and which refuse on a platform, for a partial report. */
export function commandSupport(
	namespace: string,
	platform: NodeJS.Platform,
): { works: string[]; refuses: string[] } {
	const all = commandsOf.get(namespace) ?? [];
	if (!KNOWN.has(platform)) return { works: [], refuses: [] };
	const works = all.filter((command) => !refuses(namespace, command, platform));
	return { works, refuses: all.filter((command) => refuses(namespace, command, platform)) };
}

export function supports(namespace: string, command: string, platform: NodeJS.Platform): Support {
	const all = commandsOf.get(namespace);
	if (all === undefined || !all.includes(command) || !KNOWN.has(platform)) return "unknown";
	if (refuses(namespace, command, platform)) return "none";
	return all.some((other) => other !== command && refuses(namespace, other, platform))
		? "partial"
		: "real";
}

/** Namespace-level verdict for a report row that names no single command. */
export function supportFor(namespace: string, platform: NodeJS.Platform): Support {
	const all = commandsOf.get(namespace);
	if (all === undefined || !KNOWN.has(platform)) return "unknown";
	const split = commandSupport(namespace, platform);
	if (split.refuses.length === 0) return "real";
	return split.works.length === 0 ? "none" : "partial";
}

/** Static tables, exposed so the drift test can fail on a stale key, not only on a missing one. */
export function tables(): {
	bareOn: Readonly<Record<string, string>>;
	noneEverywhere: Readonly<Record<string, string>>;
	noneOn: Readonly<Record<string, string>>;
	realOnBare: Readonly<Record<string, string>>;
} {
	return {
		bareOn: BARE_ON,
		noneEverywhere: NONE_EVERYWHERE,
		noneOn: NONE_ON,
		realOnBare: REAL_ON_BARE,
	};
}
