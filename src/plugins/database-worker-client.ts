/**
 * The plugin's handle on its database worker. One worker per plugin instance, created on first
 * command, unref'd so an app that never closes a handle still exits, and disposed at shutdown so
 * every SQLite connection the process owned goes away with it.
 */
import { CrustError } from "../bridge/errors";
import type { DatabaseCommand, DatabaseReply, DatabaseRequest } from "./database-worker-protocol.ts";

type Waiter = { readonly resolve: (value: unknown) => void; readonly reject: (error: unknown) => void };

export interface DatabaseWorker {
	/** A command whose reply the caller needs. */
	request<T>(command: DatabaseCommand): Promise<T>;
	/** A command the caller does not wait for, `close` being the only one. */
	post(command: DatabaseCommand): void;
	/** Terminate the worker, closing every connection it owns. Idempotent. */
	dispose(): void;
}

const live = new Set<DatabaseWorker>();
let shutdownHooked = false;

/** One hook for every instance, so an app creating many adds no listener per plugin. */
function hookShutdown(): void {
	if (shutdownHooked) return;
	shutdownHooked = true;
	process.once("beforeExit", () => {
		for (const instance of [...live]) instance.dispose();
	});
}

const describe = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

export function createDatabaseWorker(): DatabaseWorker {
	let worker: Worker | undefined;
	let next = 0;
	const waiting = new Map<number, Waiter>();

	const onMessage = (event: MessageEvent<DatabaseReply>): void => {
		const reply = event.data;
		const waiter = waiting.get(reply.id);
		if (waiter === undefined) return;
		waiting.delete(reply.id);
		if (reply.kind === "result") waiter.resolve(reply.value);
		else if (reply.kind === "failure") waiter.resolve(reply.failure);
		else waiter.reject(new CrustError(reply.code, reply.message));
	};

	const onError = (event: ErrorEvent): void => {
		const failure = new CrustError(
			"handler-error",
			`database worker: ${event.message || describe(event.error)}`,
		);
		for (const waiter of waiting.values()) waiter.reject(failure);
		waiting.clear();
	};

	const ensure = (): Worker => {
		if (worker !== undefined) return worker;
		const created = new Worker(new URL("./database-worker.ts", import.meta.url).href);
		created.unref();
		created.onmessage = onMessage;
		created.onerror = onError;
		worker = created;
		return created;
	};

	const client: DatabaseWorker = {
		request: <T>(command: DatabaseCommand): Promise<T> =>
			new Promise<T>((resolve, reject) => {
				const id = ++next;
				waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
				ensure().postMessage({ ...command, id } satisfies DatabaseRequest);
			}),
		post: (command: DatabaseCommand): void => {
			ensure().postMessage({ ...command, id: ++next } satisfies DatabaseRequest);
		},
		dispose: (): void => {
			if (worker !== undefined) {
				const failure = new CrustError("handler-error", "database worker was disposed");
				for (const waiter of waiting.values()) waiter.reject(failure);
				waiting.clear();
				worker.terminate();
				worker = undefined;
			}
			live.delete(client);
		},
	};
	live.add(client);
	hookShutdown();
	return client;
}
