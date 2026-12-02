/**
 * The two refusal shapes every platform's browser adapter answers. Kept in the plugin rather than in
 * one platform's directory because all three implementations produce them, and a second copy is a
 * second message a page has to read.
 */
import { CrustError } from "@/bridge/errors";
import type { BrowserFailure } from "./browser-types";

/** An adapter throw as a value; a resolver's `bad-request` stays the code the caller can fix. */
export function asFailure(error: unknown): BrowserFailure {
	if (error instanceof CrustError && error.code === "bad-request") {
		return { ok: false, code: "bad-request", message: error.message };
	}
	return {
		ok: false,
		code: "handler-error",
		message: error instanceof Error ? error.message : String(error),
	};
}

/** An unknown surface is `not-found`, not a silent no-op. The command names itself when given. */
export function absent(label: string, command?: string): BrowserFailure {
	const what = command === undefined ? "browser" : `browser.${command}`;
	return {
		ok: false,
		code: "not-found",
		message: `${what}: no surface called ${JSON.stringify(label)} is open`,
	};
}

/**
 * An adapter call reduced to a value, so a throw never rejects an invoke. Shared by every browser
 * command rather than repeated six times in the plugin.
 */
export function guarded<Result>(call: () => Result): Result | BrowserFailure {
	try {
		return call();
	} catch (error) {
		return {
			ok: false,
			code: "handler-error",
			message: error instanceof Error ? error.message : String(error),
		};
	}
}
