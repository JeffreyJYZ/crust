/**
 * The one refusal path of the lifecycle drain, split out of `app-watch.ts` when
 * the native-quit wiring pushed that file past the line cap. A source that cannot
 * yield events is named once on the `error` channel, then polling stops.
 */

import { logLifecycleError } from "./app-log.ts";
import type { AppEvent, AppListener } from "./app-types.ts";

export function reportLifecycleRefusal(
	cause: unknown,
	listeners: Map<AppEvent, Set<AppListener>>,
): void {
	const error = cause instanceof Error ? cause : new Error(String(cause));
	logLifecycleError(error);
	const errorListeners = listeners.get("error");
	if (errorListeners?.size) {
		for (const listener of errorListeners) {
			void Promise.resolve()
				.then(() => listener(error))
				.catch((thrown: unknown) => {
					const text = thrown instanceof Error ? thrown.message : String(thrown);
					console.warn(`  lifecycle an error listener threw: ${text}`);
				});
		}
	} else {
		// No subscriber to the channel: still never silent.
		console.warn(`  lifecycle ${error.message}`);
	}
}
