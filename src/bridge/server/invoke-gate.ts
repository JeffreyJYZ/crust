/**
 * The capability gate, split out of `invoke.ts` when the ordering fix pushed that file past the
 * 200-line cap.
 *
 * The gate runs before anything resolves a handler, and that order is the point: resolving is what
 * builds a deferred plugin, so a label that may not call a command must not pay for its native half
 * or see a build failure. `forbidden` is the truthful answer to a refused call, never `handler-error`,
 * and an ungranted namespace stays refused even when its build would throw.
 */

import { CrustError } from "../errors";
import { logEvent } from "@/logging/logger";
import { refuseRecord } from "@/logging/records";
import { candidateActions, effectiveAction } from "./actions.ts";
import { type CompiledCapabilities, forbiddenMessage } from "./capabilities.ts";

export interface CapabilityRequest {
	plugin: string;
	command: string;
	args: unknown;
	/** The label bound to the credential; the sole authority. */
	authority: string | undefined;
	/** The label a failure is attributable to, which may be the page's routing hint. */
	window: string | undefined;
	capabilities: CompiledCapabilities;
}

/** Throw `forbidden` unless one of the request's candidate actions is granted to the authority. */
export function enforceCapability(request: CapabilityRequest): void {
	const { plugin, command, args, authority, window, capabilities } = request;
	const action = effectiveAction(plugin, command, args);
	const allowed = candidateActions(plugin, command, args).some((candidate) =>
		capabilities.allows(authority, candidate),
	);
	if (allowed) return;
	logEvent(
		refuseRecord({ reason: "capability", window, ns: plugin, cmd: command, detail: action }),
	);
	throw new CrustError("forbidden", forbiddenMessage(action, authority, capabilities));
}
