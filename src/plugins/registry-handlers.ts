/**
 * Turning a `HandlerSource` into the flat `"<plugin>.<command>"` table a bridge starts with. Split
 * out of `registry.ts` at the 200-line cap when the deferred-plugin seam was added there.
 *
 * A registry is expanded through its own `handlers()`, which lists a deferred plugin only once it
 * has been built; the bridge keeps that registry as a fallback lookup, so a command a page names
 * still resolves. An explicit list is a caller that wants the handlers, so a deferred entry is built
 * here rather than silently vanishing from the table.
 */

import { CrustError } from "../bridge/errors";
import type { CommandHandler, CommandMap, PluginDefinition } from "./define";
import { materialisePlugin } from "./lazy";
import { PluginRegistry, type HandlerSource } from "./registry";

function addHandler(
	table: Map<string, CommandHandler>,
	key: string,
	handler: CommandHandler,
): void {
	if (table.has(key)) throw new CrustError("bad-request", `duplicate handler "${key}"`);
	table.set(key, handler);
}

/** Resolve a `HandlerSource` to a flat table; a record's dotted keys are the internal escape hatch. */
export function handlerMap(source: HandlerSource): Map<string, CommandHandler> {
	const table = new Map<string, CommandHandler>();

	if (source instanceof PluginRegistry) {
		for (const [key, handler] of source.handlers()) addHandler(table, key, handler);
		return table;
	}

	if (Array.isArray(source)) {
		for (const entry of source as readonly PluginDefinition[]) {
			const plugin = materialisePlugin(entry);
			if (!plugin || typeof plugin.name !== "string" || typeof plugin.commands !== "object") {
				throw new CrustError(
					"bad-request",
					"handlers: an entry is not a plugin definition",
				);
			}
			for (const [command, handler] of Object.entries(plugin.commands)) {
				if (typeof handler !== "function") {
					throw new CrustError(
						"bad-request",
						`handlers: ${plugin.name}.${command} is not a function`,
					);
				}
				addHandler(table, `${plugin.name}.${command}`, handler);
			}
		}
		return table;
	}

	for (const [key, value] of Object.entries(
		source as Record<string, CommandHandler | CommandMap>,
	)) {
		if (typeof value === "function") {
			if (!key.includes(".")) {
				throw new CrustError(
					"bad-request",
					`handlers: "${key}" needs a "plugin.command" form`,
				);
			}
			addHandler(table, key, value);
			continue;
		}
		if (typeof value !== "object" || value === null) {
			throw new CrustError(
				"bad-request",
				`handlers: "${key}" is neither a handler nor a command map`,
			);
		}
		for (const [command, handler] of Object.entries(value)) {
			if (typeof handler !== "function") {
				throw new CrustError(
					"bad-request",
					`handlers: ${key}.${command} is not a function`,
				);
			}
			addHandler(table, `${key}.${command}`, handler);
		}
	}
	return table;
}
