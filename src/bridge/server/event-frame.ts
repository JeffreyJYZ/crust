/** The SSE frame format, shared by the stream and the reload watcher. */

import { readFileSync } from "node:fs";

export function tokenOf(file: string): string {
	try {
		return readFileSync(file, "utf8").trim();
	} catch {
		return "";
	}
}

/**
 * One SSE frame. `data` is JSON, so it can never carry a line break; `event` is a name the
 * emitter chose, and a raw `\n` in it would end the frame and let the rest forge `data:`/`event:`
 * lines for every other subscriber — so a name is forced onto one line here rather than trusted.
 */
export function sseFrame(event: string, data: unknown): string {
	let payload: string;
	try {
		payload = data === undefined ? "null" : JSON.stringify(data);
	} catch {
		payload = JSON.stringify(String(data));
	}
	const name = String(event).replace(/[\r\n]/g, " ");
	return `event: ${name}\ndata: ${payload}\n\n`;
}
