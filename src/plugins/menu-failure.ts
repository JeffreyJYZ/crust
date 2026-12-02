/**
 * The refusal helpers `crust:menu` answers with, split from the command surface for the line cap.
 * Every shape here is a typed failure rather than a throw: a menu adapter that misbehaves must not
 * turn an invoke into a rejected promise a page cannot read.
 */

import { notImplemented, type NotImplemented } from "./define";
import { type MenuFailureCode, MenuSpecError } from "./menu-spec";

export interface MenuFailure {
	readonly ok: false;
	readonly code: MenuFailureCode;
	readonly message: string;
	/** The accelerator token at fault, verbatim, when one can be named. */
	readonly part?: string;
}

/** The refusal a platform with no AppKit menu gives, naming the framework a caller must pass. */
export function missingMenu(command: string): NotImplemented {
	return notImplemented(
		`menu.${command} needs NSMenu: NSApplication's menu bar, NSMenu and NSMenuItem are AppKit, and this platform has no adapter for them. Pass a MenuAdapter to createMenuPlugin when one is reachable.`,
		"NSMenu",
	);
}

/** A spec error becomes its own code plus the token at fault; anything else is a handler error. */
export function menuFailed(error: unknown): MenuFailure {
	if (error instanceof MenuSpecError) {
		return error.part === undefined
			? { ok: false, code: error.code, message: error.message }
			: {
					ok: false,
					code: error.code,
					message: error.message,
					part: error.part,
				};
	}
	return {
		ok: false,
		code: "handler-error",
		message: error instanceof Error ? error.message : String(error),
	};
}

export function unknownMenuMember(member: string): MenuFailure {
	return {
		ok: false,
		code: "unknown-adapter",
		message: `crust: menu adapter does not implement ${member}`,
	};
}

/** Run a command body and turn a throw into a typed failure. */
export function menuAttempt<Result>(body: () => Result): Result | MenuFailure {
	try {
		return body();
	} catch (error) {
		return menuFailed(error);
	}
}
