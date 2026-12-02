/**
 * The accepted answer's paths, checked before they are believed. Kept apart so `dialog.ts` stays
 * under the line cap. The shim reports a cut path with a negative count rather than a truncated
 * string: returning a shorter path would name a file the human never picked.
 */
import { DIALOG_MAX_PATHS } from "@/plugins/dialog-transport";
import { LINUX_DIALOG_TRUNCATED } from "./dialog-status.ts";
import type { LinuxShim } from "./shim-ffi.ts";

export function readDialogPaths(native: LinuxShim, command: string): string[] {
	const count = Number(native.shim_dialog_count?.() ?? 0);
	if (count === LINUX_DIALOG_TRUNCATED) {
		throw new Error(`crust: ${command} selected a path longer than the 1023-byte shim buffer`);
	}
	if (!Number.isInteger(count) || count < 1 || count > DIALOG_MAX_PATHS) {
		throw new Error(`crust: ${command} reported ${count} paths, outside 1…${DIALOG_MAX_PATHS}`);
	}
	const paths: string[] = [];
	for (let index = 0; index < count; index++) {
		const path = String(native.shim_dialog_path?.(index) ?? "");
		if (path.length === 0) {
			throw new Error(`crust: ${command} answered a pick with an empty path at ${index}`);
		}
		paths.push(path);
	}
	return paths;
}
