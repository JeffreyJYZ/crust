/**
 * A backend may hold fewer terminals than the plugin's live cap: Windows owns a fixed ConPTY slot
 * table. The backend declares that number here, `pty.open` takes the smaller of the two, and a
 * refusal from the backend's own table keeps the named `terminal-limit` code instead of becoming a
 * generic spawn failure. The plugin never imports a platform module to learn this.
 */

/** A property a backend sets to bound the terminals it can actually hold. */
export const PTY_CAPACITY = Symbol("pty.capacity");

/** The code for a capacity refusal, whatever layer noticed it first. */
export const TERMINAL_LIMIT = "terminal-limit";

export function backendCapacity(backend: unknown): number | undefined {
	const value = (backend as { [PTY_CAPACITY]?: unknown } | null)?.[PTY_CAPACITY];
	return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

export function errorCode(error: unknown): string | undefined {
	const value = (error as { code?: unknown } | null)?.code;
	return typeof value === "string" ? value : undefined;
}

/** A backend throw that `pty.open` must report as a limit rather than a spawn failure. */
export function terminalLimitError(message: string): Error {
	return Object.assign(new Error(message), { code: TERMINAL_LIMIT });
}
