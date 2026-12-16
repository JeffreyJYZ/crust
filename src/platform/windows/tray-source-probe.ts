/**
 * Read-only C source probe shared by the Windows tray freeze suites. Reads the parts that carry the
 * worker and drops `//` lines so prose mentioning a call cannot satisfy an assertion about code.
 */
import { readNotifyTrayPart } from "./notify-tray-source.ts";

export const LOAD = readNotifyTrayPart("60b_notify_load.c");
export const NOTIFY = readNotifyTrayPart("61_notify.c");
export const TRAY = readNotifyTrayPart("62_tray.c");
export const WORKER = readNotifyTrayPart("62b_tray_thread.c");
export const ALL = `${LOAD}\n${NOTIFY}\n${TRAY}\n${WORKER}`;
export const CODE = ALL.split("\n")
	.filter((line) => !line.trim().startsWith("//"))
	.join("\n");

/** The body of one C function, from its signature to the next top-level closing brace. */
export function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	if (start < 0) return "";
	return source
		.slice(start, source.indexOf("\n}", start) + 2)
		.split("\n")
		.filter((line) => !line.trim().startsWith("//"))
		.join("\n");
}
