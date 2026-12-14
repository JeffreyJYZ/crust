/**
 * `browser.update`: change one surface without rebuilding it. Split from `browser.ts` so the
 * command map stays under the line cap and the patch reading lives beside the other argument
 * readers.
 *
 * The ownership check is the same one every other surface command makes: a label another window
 * opened stays refused, including for a hidden surface. A hidden surface is still in the store, so
 * `state` answers for it and `close` tears it down normally.
 */
import { readText, readUpdate } from "./browser-args";
import { guarded } from "./browser-failures";
import type { BrowserAdapter, BrowserFailure } from "./browser-types";
import type { NotImplemented, PluginContext } from "./define";

export type Updated = { ok: true } | BrowserFailure;

/** What the handler needs from the plugin: the adapter, the owner check, and the no-adapter answer. */
export interface UpdateDeps {
	adapter?: BrowserAdapter;
	mine(label: string, ctx: PluginContext, command: string): BrowserFailure | undefined;
	missing(command: string): NotImplemented;
}

export function updateCommand(deps: UpdateDeps) {
	return (args: unknown, ctx: PluginContext): Updated | NotImplemented => {
		const label = readText(args, "label", "update");
		if (typeof label !== "string") return label;
		const refusal = deps.mine(label, ctx, "update");
		if (refusal) return refusal;
		const patch = readUpdate(args, "update");
		if ("ok" in patch) return patch;
		const adapter = deps.adapter;
		if (!adapter) return deps.missing("update");
		return guarded(() => adapter.update(label, patch.patch));
	};
}
