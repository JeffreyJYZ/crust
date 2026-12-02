/**
 * The "every window is gone" watch and what a quit means for it, split out of `app.ts` when the
 * lifecycle logging pushed the class past the line cap.
 *
 * The platform's lifecycle source only sees a user's ⌘Q, so the save-on-quit events are emitted
 * here too: the most common quit is every window closing, and a listener that throws must not keep
 * a windowless process alive. `emitOnQuit` names the error and still lets the next event and the
 * quit run.
 */

import type { BridgeTarget } from "@/bridge/server.ts";
import type { CrustConfig } from "@/config";
import { emitOnQuit } from "./app-watch.ts";
import { watchWindows } from "./app-window-poll.ts";
import { finishQuit } from "./app-quit.ts";
import type { AppEvent, AppListener, Platform } from "./app-types.ts";

export function watchAllClosed(
	listeners: Map<AppEvent, Set<AppListener>>,
	config: CrustConfig,
	platform: Platform,
	begin: () => boolean,
	bridge?: BridgeTarget,
): ReturnType<typeof setInterval> | undefined {
	// Installed even with no `window-all-closed` listener: revoking a closed window's credential is
	// not an app choice, and gating it on a listener would leave the token live (8.5.1).
	const revoke = bridge?.revokeWindow;
	if (revoke === undefined) {
		if (!listeners.get("window-all-closed")?.size) return undefined;
	}
	return watchWindows(
		config,
		platform,
		() => {
			if (!begin()) return;
			void emitOnQuit(listeners, "window-all-closed").then(() =>
				finishQuit(listeners, platform),
			);
		},
		250,
		revoke === undefined ? undefined : (label) => void revoke(label),
	);
}
