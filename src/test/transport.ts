/**
 * The bridge transport for `crust/test`: one POST to `/_crust/invoke` with a
 * label's handshake token, the same request the page client sends from
 * inside the webview. Split from `connect.ts` (gate and handshake) for the
 * line cap.
 */

import { NotATestRunError, TestInvokeError } from "./errors.ts";

export type TestFetch = (input: string, init?: RequestInit) => Promise<Response>;
export type TestSleep = (ms: number) => Promise<void>;

/** One connected window: raw invoke, a sibling page on the same bridge, and close. */
export interface TestConnection {
	readonly label: string;
	readonly url: string;
	readonly closed: boolean;
	invoke<T = unknown>(plugin: string, command: string, args?: unknown): Promise<T>;
	/** A connection for another label, on this bridge, with that label's own token. */
	page(label: string): TestConnection;
	/** Drop this connection only. The test command owns the app process and kills it. */
	close(): void;
}

export interface ConnectionInit {
	url: string;
	tokens: Record<string, string>;
	label: string;
	token: string;
	fetch: TestFetch;
}

function failure(
	code: unknown,
	message: unknown,
	fallback: string,
	status: number,
	requires?: unknown,
): TestInvokeError {
	return new TestInvokeError(
		typeof code === "string" ? code : "handler-error",
		typeof message === "string" ? message : fallback,
		status,
		typeof requires === "string" ? requires : undefined,
	);
}

/** Build one bridge connection. The token is dropped on close; nothing is killed. */
export function createConnection(init: ConnectionInit): TestConnection {
	const url = init.url.replace(/\/+$/, "");
	let token = init.token;
	let closed = false;
	const connection: TestConnection = {
		label: init.label,
		url,
		get closed() {
			return closed;
		},
		async invoke<T = unknown>(plugin: string, command: string, args?: unknown): Promise<T> {
			if (closed)
				throw failure("closed", `crust/test: page "${init.label}" was closed`, "", 0);
			const response = await init.fetch(`${url}/_crust/invoke`, {
				method: "POST",
				headers: {
					origin: new URL(url).origin,
					authorization: `Bearer ${token}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					plugin,
					command,
					args: args === undefined ? null : args,
					window: init.label,
				}),
			});
			const text = await response.text();
			let body: unknown;
			try {
				body = JSON.parse(text);
			} catch {
				throw failure(
					"bad-response",
					`bridge returned non-json (${response.status}): ${text.slice(0, 200)}`,
					"",
					response.status,
				);
			}
			const envelope = body as {
				ok?: unknown;
				result?: unknown;
				error?: { code?: unknown; message?: unknown; requires?: unknown };
			} | null;
			if (envelope === null || envelope.ok !== true) {
				const error = envelope?.error;
				throw failure(
					error?.code,
					error?.message,
					"invoke failed",
					response.status,
					error?.requires,
				);
			}
			const result = envelope.result;
			// A typed command failure (`{ ok: false, code, message }`) rides inside a
			// successful envelope. Surface the plugin's own message, not the HTTP status.
			if (
				typeof result === "object" &&
				result !== null &&
				(result as { ok?: unknown }).ok === false
			) {
				const failed = result as { code?: unknown; message?: unknown; requires?: unknown };
				throw failure(
					failed.code,
					failed.message,
					`${plugin}.${command} failed`,
					response.status,
					failed.requires,
				);
			}
			return result as T;
		},
		page(label: string): TestConnection {
			if (closed)
				throw failure("closed", `crust/test: page "${init.label}" was closed`, "", 0);
			const sibling = init.tokens[label];
			if (sibling === undefined || sibling === "") {
				throw new NotATestRunError(
					`crust: this run was not started by the test command for window "${label}": ` +
						`the handshake carries no token for that label, so there is no test session to drive it with`,
				);
			}
			return createConnection({ ...init, url, label, token: sibling });
		},
		close(): void {
			closed = true;
			token = "";
		},
	};
	return connection;
}
