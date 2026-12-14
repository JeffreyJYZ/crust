/**
 * `browser.capture`: the surface's own render. Split from `browser.ts` so the command map stays
 * under the line cap; the ownership check is the same one every surface command makes.
 */
import { readText } from "./browser-args";
import type { BrowserAdapter, BrowserCapture, BrowserFailure } from "./browser-types";
import type { NotImplemented, PluginContext } from "./define";

export type Captured = (BrowserCapture & { ok: true }) | BrowserFailure;

export interface CaptureDeps {
	adapter?: BrowserAdapter;
	mine(label: string, ctx: PluginContext, command: string): BrowserFailure | undefined;
	missing(command: string): NotImplemented;
}

export function captureCommand(deps: CaptureDeps) {
	return async (args: unknown, ctx: PluginContext): Promise<Captured | NotImplemented> => {
		const label = readText(args, "label", "capture");
		if (typeof label !== "string") return label;
		const refusal = deps.mine(label, ctx, "capture");
		if (refusal) return refusal;
		const adapter = deps.adapter;
		if (!adapter) return deps.missing("capture");
		try {
			return await adapter.capture(label);
		} catch (error) {
			return {
				ok: false,
				code: "handler-error",
				message: error instanceof Error ? error.message : String(error),
			};
		}
	};
}
