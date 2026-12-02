/**
 * The bridge's additions to `PluginContext`. The emit helpers are optional capabilities supplied
 * by a started bridge, so a plugin tested on its own keeps working with the plain two-argument
 * `emit`. `owner` is the authoritative window label, added by augmentation below.
 */

import type { PluginContext } from "../../plugins/define.ts";

/**
 * The authoritative window identity, visible to every plugin through the shared interface without
 * changing `window`'s page-supplied hint semantics. This augmentation lives in the bridge because
 * only the bridge can bind a token to a label; a plugin importing `define.ts` alone sees the field.
 */
declare module "../../plugins/define.ts" {
	interface PluginContext {
		/**
		 * The label bound to the presenting credential when its document was minted. Use this for
		 * "which window is this really" — unlike `window`, no body or query hint can change it.
		 * Absent only outside a bridge invocation, where there is no credential.
		 */
		readonly owner?: string;
	}
}

export type ScopedEmitter = (event: string, data: unknown, label?: string) => void;

export interface BridgePluginContext extends PluginContext {
	/** `Events.emit` with the optional label. Absent outside a started bridge. */
	emitScoped?: ScopedEmitter;
	/** Revoke every document token bound to a label, for the window-close path. */
	revokeDocumentTokens?: (label: string) => void;
}

/**
 * Payloads that describe work one window caused. Shell output, sidecar output and download
 * progress carry paths and text a different window must not receive. Everything else — theme,
 * deep links, shortcuts, menu, power, network status — stays app-wide.
 */
export const WINDOW_PRIVATE_EVENTS = new Set([
	"shell-output",
	"sidecar-stdout",
	"sidecar-exit",
	"download:started",
	"download:progress",
	"download:finished",
	"download:failed",
]);

/**
 * Bind a private event to its calling window; leave an app-wide event unscoped.
 *
 * A private event with no authority is **dropped**, not broadcast (B3). `authority` is the label
 * bound to the presenting credential, and it is `undefined` for a token whose label entry was
 * deleted, for an unlabelled token, and for a host call. Passing that through to `emitScoped` meant
 * "no label", which `Events.emit` reads as the app-wide broadcast — so a download or shell payload
 * with no owner reached every window's stream. There is no correct recipient for a private payload
 * with no owner, so the only safe answer is to send it to nobody.
 */
export function scopedEmit(
	ctx: BridgePluginContext,
	event: string,
	data: unknown,
	authority: string | undefined,
): void {
	if (!WINDOW_PRIVATE_EVENTS.has(event)) {
		ctx.emit(event, data);
		return;
	}
	if (ctx.emitScoped === undefined) {
		ctx.emit(event, data);
		return;
	}
	if (authority === undefined) return;
	ctx.emitScoped(event, data, authority);
}
