/**
 * The plugin registration surface `App` inherits: mounting a project's own plugins, listing
 * them for the bridge snapshot, and the live sink the runtime wires once the bridge starts.
 * Split out of `app.ts` when the sink pushed it past the line cap; the started check stays in
 * `App`, which binds its flag here at construction.
 */

import { mountable } from "./plugins/mountable.ts";
import type { PluginDefinition } from "./plugins/define.ts";

export class PluginHost {
	readonly #plugins = new Map<string, PluginDefinition>();
	#pluginSink?: (plugin: PluginDefinition) => void;
	#started: () => boolean = () => false;

	/** `App` binds its started flag here so `use` and the sink refuse after `run()` starts. */
	protected bindStarted(started: () => boolean): void {
		this.#started = started;
	}

	/** Mount a plugin of your own; `mountable` refuses a duplicate, a built-in or `app`. */
	use(plugin: PluginDefinition): this {
		if (this.#started())
			throw new Error("crust: cannot mount a plugin after app.run() has started");
		const definition = mountable(plugin, this.#plugins);
		this.#plugins.set(definition.name, definition);
		// An entry that awaited before mounting (a floating `main()`) mounts after the bridge
		// snapshotted `plugins()` at its start; the sink registers it live in that table.
		this.#pluginSink?.(definition);
		return this;
	}

	/**
	 * Hand the host the live plugin sink the runtime wires once the bridge starts, so a plugin
	 * mounted after that start still reaches the handler table. Mounts before the sink is set
	 * ride the snapshot `startBridgeFor` registers, as before.
	 */
	setPluginSink(sink: (plugin: PluginDefinition) => void): this {
		if (this.#started()) throw new Error("crust: cannot set a plugin sink on a running app");
		this.#pluginSink = sink;
		return this;
	}

	/** Every mounted plugin, in mount order. The bridge registers these as it starts. */
	plugins(): readonly PluginDefinition[] {
		return [...this.#plugins.values()];
	}
}
