/**
 * A plugin whose module is read and whose definition is built on the first call that needs one.
 *
 * The launch used to build every native namespace before the window existed, including the ones a
 * given app never calls, so `store`, `database`, `stronghold`, `shell`, `sidecar`, `keychain`,
 * `menu`, `downloads` and the feature set all cost CPU at launch for a page that never touches them.
 * `lazyPlugin` defers that work while keeping the same surface: the name is a literal (so
 * `selectedPlugins` and a capability grant still match it), every command answers on first invoke
 * with its real grants, and the definition is built synchronously so a handler that returns a value
 * rather than a promise still returns one.
 *
 * A build that throws is not swallowed: the first command that needs the plugin receives a
 * `handler-error` naming the plugin, the bridge logs it as a failed invoke, and every later call
 * rethrows the same error instead of half-building a second definition. A namespace that would have
 * reported a missing native half at registration reports it the moment its definition exists, which
 * is the same line one call later.
 */
import { CrustError } from "../bridge/errors";
import type { CommandMap, PluginDefinition } from "./define";
import { reportNativeGaps } from "./native-gaps";

const deferred = new WeakSet<object>();
const built = new WeakMap<object, PluginDefinition>();

/** True when this definition has not been built yet, so callers that would build it can ask first. */
export function isLazyPlugin(plugin: PluginDefinition): boolean {
	return deferred.has(plugin);
}

/** The built definition, or `undefined` when this one is not deferred. Never builds. */
export function builtPlugin(plugin: PluginDefinition): PluginDefinition | undefined {
	return built.get(plugin);
}

function buildFailure(name: string, error: unknown): CrustError {
	return new CrustError(
		"handler-error",
		`plugin "${name}" failed to build: ${error instanceof Error ? error.message : String(error)}`,
	);
}

/**
 * Declare a plugin that is built on first use. `build` must be synchronous: a command handler has to
 * answer in the same turn it is called, so an async build would turn a plain return into a promise
 * and change the wire shape. Module loading inside it therefore uses `require`, Bun's one
 * synchronous loader.
 */
export function lazyPlugin<Name extends string>(
	name: Name,
	build: () => PluginDefinition,
): PluginDefinition<Name, CommandMap> {
	let real: PluginDefinition | undefined;
	let failure: CrustError | undefined;
	const load = (): PluginDefinition => {
		if (real !== undefined) return real;
		if (failure !== undefined) throw failure;
		try {
			const definition = build();
			if (definition.name !== name) {
				throw new Error(`build answered "${definition.name}", expected "${name}"`);
			}
			// Worth saying now, not later: the report is what tells an author their platform lacks the
			// native half, and it must not wait for a page call that will refuse anyway.
			reportNativeGaps([definition]);
			real = definition;
			return definition;
		} catch (error) {
			failure = error instanceof CrustError ? error : buildFailure(name, error);
			throw failure;
		}
	};
	const commands = new Proxy({} as CommandMap, {
		get: (_target, key) => {
			if (typeof key !== "string") return undefined;
			const handler = load().commands[key];
			// A command is a closure, never a method that reads `this`, so it is handed over unbound.
			return handler;
		},
		has: (_target, key) => typeof key === "string" && Object.hasOwn(load().commands, key),
		ownKeys: () => Reflect.ownKeys(load().commands),
		getOwnPropertyDescriptor: (_target, key) => {
			if (typeof key !== "string") return undefined;
			const handler = load().commands[key];
			if (handler === undefined) return undefined;
			return {
				value: handler,
				enumerable: true,
				configurable: true,
				writable: false,
			};
		},
	});
	const definition: PluginDefinition<Name, CommandMap> = {
		name,
		get commands() {
			return commands;
		},
		get native() {
			return load().native;
		},
	};
	deferred.add(definition);
	// `build` is kept off the definition so `Object.keys` and a JSON dump never show it.
	Object.defineProperty(definition, Symbol.for("crust.lazy.build"), {
		value: () => {
			const result = load();
			built.set(definition, result);
			return result;
		},
	});
	return definition;
}

/** Build now, for a caller that explodes a plugin list rather than resolving one command. */
export function materialisePlugin(plugin: PluginDefinition): PluginDefinition {
	return built.get(plugin) ?? (deferred.has(plugin) ? buildNow(plugin) : plugin);
}

function buildNow(plugin: PluginDefinition): PluginDefinition {
	const make = (plugin as unknown as Record<symbol, () => PluginDefinition>)[
		Symbol.for("crust.lazy.build")
	];
	return make === undefined ? plugin : make();
}
