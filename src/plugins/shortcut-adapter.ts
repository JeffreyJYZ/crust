/**
 * The native half of `crust:shortcut`, split from the factory so the adapter contract can be imported
 * without the command surface. It owns only the OS: the plugin keeps the registry, so an adapter never
 * has to answer `list` or `isRegistered` and a fake stays trivial.
 */

import type { ParsedAccelerator } from "./shortcut-accelerator";
import type { ShortcutFailure, ShortcutFailureCode, ShortcutResult } from "./shortcut-types";

export interface ShortcutAdapter {
	register(parsed: ParsedAccelerator): ShortcutResult;
	unregister(parsed: ParsedAccelerator): boolean;
	unregisterAll(): number;
	/** Called with the canonical accelerator when a hot key fires; returns an unsubscribe. */
	onTrigger(handler: (accelerator: string) => void): () => void;
}

export function refusal(
	code: ShortcutFailureCode,
	message: string,
	part?: string,
): ShortcutFailure {
	return part === undefined ? { ok: false, code, message } : { ok: false, code, message, part };
}
