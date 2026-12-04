/**
 * The plugin seam. A plugin is a name plus a command map; the bridge keys handlers as `"<plugin>.<command>"`, and `definePlugin` refuses a name that would make that key ambiguous, so a command can never be reached under the wrong plugin.
 * A command the platform cannot run yet returns a typed `NotImplemented` instead of pretending — fail honestly, not silently.
 */

import { CrustError, toCrustError } from "../bridge/errors";

export type MaybePromise<T> = T | Promise<T>;

/** What every handler is given besides its own arguments. */
export interface PluginContext {
	/** Push a server-sent event to every connected page. */
	emit(event: string, data: unknown): void;
	/**
	 * Which window the calling page said it is, from the `?window=<label>` its URL carried. The
	 * bridge hands over the label the request carried; `window.label` is the one command that
	 * answers it.
	 *
	 * A hint, never authority: the page states it and the bridge cannot verify it, so it may only
	 * route a command to a window and must never grant anything. The bearer token is the credential.
	 */
	window?: string;
	/**
	 * Stable identity of the calling document, minted by the bridge from its bearer token. Unlike
	 * `emit`, which is one process-wide function shared by every page, this differs between two
	 * pages in the *same* window and stays the same across that page's commands. Plugins that keep
	 * per-page listener bookkeeping (navigation, deep links) key on this when it is present.
	 */
	pageId?: string;
	/**
	 * The validated origin of the calling document — scheme, host, port, never a path. The bridge
	 * sets it from the request's own `Origin` after the origin gate has accepted it, so it is the
	 * bridge's own origin or a configured dev origin, never a value the page chose. Absent outside a
	 * bridge invocation (a host call, a unit test) and for a same-origin request that carried no
	 * `Origin` at all.
	 */
	origin?: string;
}

export type CommandHandler<Args = any, Result = any> = (
	args: Args,
	ctx: PluginContext,
) => MaybePromise<Result>;

export type CommandMap = Record<string, CommandHandler<any, any>>;

/**
 * The native half a plugin needs and whether this instance got one. `requires` is the same bare
 * symbol a `not-implemented` answer carries, so a startup report names exactly what a later call
 * would blame. Absent means the plugin needs no native half and must not appear in that report.
 */
export interface NativeRequirement {
	readonly requires: string;
	readonly available: boolean;
}

export interface PluginDefinition<
	Name extends string = string,
	Commands extends CommandMap = CommandMap,
> {
	readonly name: Name;
	readonly commands: Commands;
	readonly native?: NativeRequirement;
}

/** The result a command returns when the platform cannot run it yet. */
export interface NotImplemented {
	readonly ok: false;
	readonly code: "not-implemented";
	readonly message: string;
	/** The selector or framework the command is waiting on. */
	readonly requires: string;
}

export function notImplemented(message: string, requires: string): NotImplemented {
	return { ok: false, code: "not-implemented", message, requires };
}

/** A command that rejects rather than returning a value uses this. */
export class NotImplementedError extends CrustError {
	readonly requires: string;

	constructor(message: string, requires: string) {
		super("not-implemented", message, { requires });
		this.name = "NotImplementedError";
		this.requires = requires;
	}
}

export function isNotImplemented(value: unknown): value is NotImplemented {
	return (
		typeof value === "object" &&
		value !== null &&
		(value as NotImplemented).code === "not-implemented" &&
		(value as NotImplemented).ok === false
	);
}

/**
 * Run a handler from the in-process `app.invoke` path. The bridge's runner converts a returned
 * `NotImplemented` to a `not-implemented` rejection and a thrown value to a `CrustError`; this path
 * must speak the same language or a caller in `main.ts` can mistake a refusal for data. Both public
 * spellings stay — `notImplemented()` and `NotImplementedError` are two ways to reach one outcome,
 * and neither is removed.
 */
export async function invokeCommand(
	handler: (args: Record<string, unknown>) => unknown,
	args: Record<string, unknown>,
): Promise<unknown> {
	let result: unknown;
	try {
		result = await handler(args);
	} catch (error) {
		throw toCrustError(error);
	}
	if (isNotImplemented(result)) {
		throw new CrustError("not-implemented", result.message, {
			requires: result.requires,
		});
	}
	return result;
}

/**
 * Declare a plugin. The name doubles as the invoke namespace, so it must be a non-empty token with no dot: `"<plugin>.<command>"` is the handler key, and a dotted name would collide with another plugin's command.
 */
export function definePlugin<Name extends string, Commands extends CommandMap>(plugin: {
	name: Name;
	commands: Commands;
	native?: NativeRequirement;
}): PluginDefinition<Name, Commands> {
	const { name, commands, native } = plugin;
	if (typeof name !== "string" || name.length === 0) {
		throw new CrustError("bad-request", "definePlugin: name must be a non-empty string");
	}
	if (name.includes(".")) {
		throw new CrustError("bad-request", `definePlugin: name "${name}" may not contain a dot`);
	}
	if (typeof commands !== "object" || commands === null) {
		throw new CrustError(
			"bad-request",
			`definePlugin: plugin "${name}" needs a commands object`,
		);
	}
	const entries = Object.entries(commands);
	if (entries.length === 0) {
		throw new CrustError("bad-request", `definePlugin: plugin "${name}" has no commands`);
	}
	for (const [command, handler] of entries) {
		if (command.includes(".")) {
			throw new CrustError(
				"bad-request",
				`definePlugin: ${name}.${command} may not contain a dot`,
			);
		}
		if (typeof handler !== "function") {
			throw new CrustError(
				"bad-request",
				`definePlugin: ${name}.${command} is not a function`,
			);
		}
	}
	return Object.freeze({
		name,
		commands: Object.freeze({ ...commands }),
		...(native === undefined ? {} : { native: Object.freeze({ ...native }) }),
	});
}

/** Arguments of a command handler, for typed clients. */
export type ArgsOf<Handler> = Handler extends (args: infer Args, ctx: any) => any ? Args : never;

/** Resolved result of a command handler, for typed clients. */
export type ResultOf<Handler> = Handler extends (args: any, ctx: any) => infer Result
	? Awaited<Result>
	: never;

/** `{ plugin: { command: handler } }`, the shape the page-side client is typed by. */
export type CommandSchema = Record<string, CommandMap>;

/** Turn a tuple of plugin definitions into the schema a typed client takes. */
export type SchemaOf<Plugins extends readonly PluginDefinition[]> = {
	[Plugin in Plugins[number] as Plugin["name"]]: Plugin["commands"];
};
