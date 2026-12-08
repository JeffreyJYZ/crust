/**
 * The verified `kCFRunLoopDefaultMode` CFString, resolved once per process. A wrong mode makes
 * every pump tick a silent no-op, so the verify throws by name instead of pumping nothing.
 * Split out of `platform.ts` when the deferred launch finish pushed it to the line cap.
 */
import { ptrValue, S } from "./objc.ts";
import { shim } from "./shim-instance.ts";

let mode = 0;

export function runLoopMode(): number {
	if (mode) return mode;
	const value = ptrValue(shim().symbols.shim_mode(), "shim_mode");
	const ok = Number(shim().symbols.shim_mode_ok(value) ?? 0) === 1;
	if (!ok) throw new Error("run loop mode did not verify, a wrong mode is a silent no-op");
	mode = value;
	return mode;
}
