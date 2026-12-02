/**
 * Finding 15's target policy, in the bridge so every window command — including the state, chrome
 * and capture groups built in other modules — is covered by one check.
 *
 * Self-targeting is unchanged. A different label needs the explicit `window:manage` grant. With no
 * capability table configured the bridge is open, so an app that never declared capabilities keeps
 * the old behaviour. `window.create` is excluded: its child-label policy lives in
 * `window-create-policy.ts`, and a new window is not "another window" being mutated.
 */

import { CrustError } from "../errors.ts";
import { logEvent } from "@/logging/logger";
import { refuseRecord } from "@/logging/records";
import type { CompiledCapabilities } from "./capabilities.ts";

export const WINDOW_MANAGE_ACTION = "window:manage";

const UNTARGETED = new Set(["create", "list", "label", "setCursor", "setCursorVisible"]);

export function targetLabel(args: unknown): string | undefined {
	if (typeof args !== "object" || args === null) return undefined;
	const value = (args as { label?: unknown }).label;
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function targetAllowed(
	plugin: string,
	command: string,
	args: unknown,
	authority: string | undefined,
	capabilities: CompiledCapabilities,
): boolean {
	if (plugin !== "window" || UNTARGETED.has(command)) return true;
	const target = targetLabel(args);
	if (target === undefined || target === authority) return true;
	return capabilities.allows(authority, WINDOW_MANAGE_ACTION);
}

/** The refusal names the grant an author must add rather than just saying "denied". */
export function targetRefusal(command: string, target: string): string {
	return (
		`window.${command} targets window "${target}", which is not the caller's window: ` +
		`grant window:manage to the caller to target other windows`
	);
}

/** The bridge runner's one-line check, including the refusal record. */
export function refuseForeignTarget(
	plugin: string,
	command: string,
	args: unknown,
	authority: string | undefined,
	capabilities: CompiledCapabilities,
	window: string | undefined,
): void {
	if (targetAllowed(plugin, command, args, authority, capabilities)) return;
	logEvent(
		refuseRecord({
			reason: "capability",
			window,
			ns: plugin,
			cmd: command,
			detail: WINDOW_MANAGE_ACTION,
		}),
	);
	throw new CrustError("forbidden", targetRefusal(command, targetLabel(args) ?? ""));
}
