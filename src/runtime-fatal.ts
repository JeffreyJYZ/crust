/**
 * Process-level fatal handlers: an uncaught exception or an unhandled rejection
 * must leave one durable `app.error` record before the process exits, instead of
 * dying silently (a LaunchServices launch has no console to catch it).
 *
 * Installed once from `startApp`, after the logger is configured and before the
 * single-instance claim, so a refused or crashed launch still writes its line.
 */
import { appRecord } from "@/logging/records";
import { flushLogger, logEvent } from "@/logging/logger";

let installed = false;
let handling = false;

function errorFields(
	reason: "uncaughtException" | "unhandledRejection",
	error: unknown,
): {
	reason: "uncaughtException" | "unhandledRejection";
	name: string;
	message: string;
	stack: string | undefined;
} {
	const err = error instanceof Error ? error : new Error(String(error));
	return {
		reason,
		name: err.name,
		message: err.message,
		stack: err.stack,
	};
}

async function handle(
	reason: "uncaughtException" | "unhandledRejection",
	error: unknown,
): Promise<void> {
	if (handling) {
		process.exit(1);
		return;
	}
	handling = true;
	try {
		logEvent(
			appRecord(
				"app.error",
				`${reason}: ${error instanceof Error ? error.message : String(error)}`,
				errorFields(reason, error),
			),
		);
		await flushLogger();
	} catch {
		// A handler that throws must not leave the process alive.
	} finally {
		process.exit(1);
	}
}

export function installFatalHandlers(): void {
	if (installed) return;
	installed = true;
	process.on("uncaughtException", (error) => {
		void handle("uncaughtException", error).catch(() => process.exit(1));
	});
	process.on("unhandledRejection", (reason) => {
		void handle("unhandledRejection", reason).catch(() => process.exit(1));
	});
}

export const registerFatalHandlers = installFatalHandlers;
export const installRuntimeFatalHandlers = installFatalHandlers;
export const registerRuntimeFatalHandlers = installFatalHandlers;
export const startFatalHandlers = installFatalHandlers;
