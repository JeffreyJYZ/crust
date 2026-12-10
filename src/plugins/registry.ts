/**
 * Plugin registry and handler resolution. The registry is the single place a plugin name becomes a handler lookup: a duplicate registration is refused rather than silently overwritten, and an unknown plugin and an unknown command produce different codes so a page can tell a stale plugin from a stale command.
 */

import { CrustError } from "../bridge/errors";
import {
	type CommandHandler,
	type CommandMap,
	isNotImplemented,
	type PluginContext,
	type PluginDefinition,
} from "./define";
import { builtPlugin, isLazyPlugin, materialisePlugin } from "./lazy";
import { reportNativeGaps } from "./native-gaps";

export { isLazyPlugin } from "./lazy";

export { nativeGaps } from "./native-gaps";

/** Anything the bridge can turn into `"<plugin>.<command>"` handlers. */
export type HandlerSource =
	PluginRegistry | readonly PluginDefinition[] | Record<string, CommandHandler | CommandMap>;

export class PluginRegistry {
	private readonly plugins = new Map<string, PluginDefinition>();

	/** Register plugins. Throws on a duplicate name instead of replacing one. */
	register(...plugins: PluginDefinition[]): this {
		for (const plugin of plugins) {
			if (!plugin || typeof plugin.name !== "string" || typeof plugin.commands !== "object") {
				throw new CrustError("bad-request", "register: not a plugin definition");
			}
			if (this.plugins.has(plugin.name)) {
				throw new CrustError(
					"bad-request",
					`plugin "${plugin.name}" is already registered`,
				);
			}
			this.plugins.set(plugin.name, plugin);
		}
		// A deferred plugin reports its own gaps the moment it is built, because reading its `native`
		// here would build it now and put the launch cost back.
		reportNativeGaps(plugins.filter((plugin) => !isLazyPlugin(plugin)));
		return this;
	}

	get size(): number {
		return this.plugins.size;
	}

	has(name: string): boolean {
		return this.plugins.has(name);
	}

	get(name: string): PluginDefinition | undefined {
		return this.plugins.get(name);
	}

	names(): string[] {
		return [...this.plugins.keys()];
	}

	commandsOf(name: string): string[] {
		const plugin = this.plugins.get(name);
		if (!plugin) throw new CrustError("unknown-plugin", `no plugin named "${name}"`);
		return Object.keys(plugin.commands);
	}

	/**
	 * One handler by its wire key, building a deferred plugin if that key names it. This is what the
	 * bridge asks when a page calls a command no table entry answers: the plugin exists, so the call
	 * builds it and runs, instead of waiting out the mount deadline and refusing.
	 */
	handler(key: string): CommandHandler | undefined {
		const dot = key.indexOf(".");
		if (dot <= 0) return undefined;
		const plugin = this.plugins.get(key.slice(0, dot));
		const command = key.slice(dot + 1);
		if (plugin === undefined || !Object.hasOwn(plugin.commands, command)) return undefined;
		return plugin.commands[command];
	}

	/** Build every plugin now. Nothing at launch does this; a test or a dump that wants it asks. */
	materialise(): this {
		for (const plugin of this.plugins.values()) materialisePlugin(plugin);
		return this;
	}

	/**
	 * Run one command. Every lookup failure is a `CrustError`, and a handler's
	 * own throw is passed through unchanged so its message reaches the page.
	 */
	async invoke(
		pluginName: string,
		commandName: string,
		args: unknown,
		ctx: PluginContext,
	): Promise<unknown> {
		const plugin = this.plugins.get(pluginName);
		if (!plugin) {
			throw new CrustError("unknown-plugin", `no plugin named "${pluginName}"`);
		}
		// `commandName` is untrusted wire data: a bare lookup would return inherited
		// `Object.prototype` functions (`constructor`, `toString`, …) and invoke them as commands.
		const handler = Object.hasOwn(plugin.commands, commandName)
			? plugin.commands[commandName]
			: undefined;
		if (typeof handler !== "function") {
			throw new CrustError(
				"unknown-command",
				`${pluginName}.${commandName} is not a command`,
			);
		}
		const result = await handler(args, ctx);
		if (isNotImplemented(result)) {
			throw new CrustError("not-implemented", result.message, {
				requires: result.requires,
			});
		}
		return result;
	}

	/** Flat `"<plugin>.<command>"` → handler table. A deferred plugin is listed only once built. */
	handlers(): Map<string, CommandHandler> {
		const table = new Map<string, CommandHandler>();
		for (const plugin of this.plugins.values()) {
			if (isLazyPlugin(plugin) && builtPlugin(plugin) === undefined) continue;
			for (const [command, handler] of Object.entries(plugin.commands)) {
				table.set(`${plugin.name}.${command}`, handler);
			}
		}
		return table;
	}
}
