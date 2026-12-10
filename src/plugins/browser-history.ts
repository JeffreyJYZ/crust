/**
 * `browser.back` and `browser.forward`: step one surface through its own history. Split from
 * `browser.ts` so the command map stays under the line cap. An empty history is a typed failure
 * rather than a silent success, so the page can tell the two apart.
 */
import { readText } from "./browser-args";
import { guarded } from "./browser-failures";
import type { BrowserAdapter, BrowserFailure } from "./browser-types";
import type { NotImplemented, PluginContext } from "./define";

export type Historied = { ok: true; moved: boolean } | BrowserFailure;

/** What the handlers need from the plugin: the adapter, the owner check, the no-adapter answer. */
export interface HistoryDeps {
	adapter?: BrowserAdapter;
	mine(label: string, ctx: PluginContext, command: string): BrowserFailure | undefined;
	missing(command: string): NotImplemented;
}

export function backCommand(deps: HistoryDeps) {
	return (args: unknown, ctx: PluginContext): Historied | NotImplemented => {
		const label = readText(args, "label", "back");
		if (typeof label !== "string") return label;
		const refusal = deps.mine(label, ctx, "back");
		if (refusal) return refusal;
		const adapter = deps.adapter;
		if (!adapter) return deps.missing("back");
		const answer = guarded(() => adapter.back(label));
		if (!answer.ok) return answer;
		if (!answer.moved)
			return {
				ok: false,
				code: "handler-error",
				message: `browser.back: no history to go back to for ${JSON.stringify(label)}`,
			};
		return answer;
	};
}

export function forwardCommand(deps: HistoryDeps) {
	return (args: unknown, ctx: PluginContext): Historied | NotImplemented => {
		const label = readText(args, "label", "forward");
		if (typeof label !== "string") return label;
		const refusal = deps.mine(label, ctx, "forward");
		if (refusal) return refusal;
		const adapter = deps.adapter;
		if (!adapter) return deps.missing("forward");
		const answer = guarded(() => adapter.forward(label));
		if (!answer.ok) return answer;
		if (!answer.moved)
			return {
				ok: false,
				code: "handler-error",
				message: `browser.forward: no history to go forward to for ${JSON.stringify(label)}`,
			};
		return answer;
	};
}
