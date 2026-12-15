/**
 * The page's transport half: one POST, one error shape, and how a result's bytes come back. Split out
 * of `install.ts` because `installCrust` is serialised whole with `Function.prototype.toString()`
 * and had reached the file cap; both halves are composed at inject time by `bootstrap.ts`, so  -
 * exactly like `installCrust`, this function may reference nothing from module scope.
 */

import type { DocumentLike, InvokeHalf } from "./invoke-half.ts";
import type { Revive } from "./reviver.ts";
import type { subscribeBatch } from "./subscribe-batch.ts";
import type * as T from "./types";
export type { DocumentLike, InvokeHalf } from "./invoke-half.ts";

/**
 * Build the page's `call(plugin, command, args)`. `label` is the window identity the page was
 * opened with; it rides on every request as a hint the bridge hands to `window.label`, never as
 * authority, the bearer token is the only credential, so a wrong label can only mislabel the
 * caller.
 *
 * When `scope.crustInvoke` exists, a darwin window installed a content-world bridge: the token lives
 * in a JavaScript world this one cannot read or patch, so this half never touches a credential and
 * only awaits that function. Everywhere else, a Vite dev page, Linux, Windows, it is absent and
 * the fetch path below runs unchanged.
 */
export function installInvoke(
	scope: Record<string, any>,
	base: string,
	token: string | undefined,
	label: string | undefined,
	onAnswer: (status: number, reason?: string) => void,
	onEvent: (event: string, payload: unknown) => void,
	reviveFactory: (scope: Record<string, any>) => Revive,
	/** Injected like `reviveFactory`: this function is serialised, so it cannot name module scope. */
	batchFactory: typeof subscribeBatch,
): InvokeHalf & { detach(event: string): void } {
	const revive = reviveFactory(scope);
	class InvokeFailure extends Error implements T.CrustInvokeError {
		readonly code: string;
		readonly status: number;
		readonly requires?: string;

		constructor(code: string, message: string, status: number, requires?: string) {
			super(message);
			this.name = "CrustInvokeError";
			this.code = code;
			this.status = status;
			if (requires !== undefined) this.requires = requires;
		}
	}
	const realmCall = scope.crustInvoke;
	const hasRealm = typeof realmCall === "function";
	const doc = scope.document as DocumentLike | undefined;
	// The content-world relay forwards JSON strings, so bytes ride as tagged base64 there; fetch uses the binary route.
	const BINARY_ARG = "__crustInvokeBinary";
	const binaryText = (bytes: Uint8Array): string => {
		const chunks: string[] = [];
		for (let at = 0; at < bytes.length; at += 0x8000)
			chunks.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
		return btoa(chunks.join(""));
	};
	const asked: Record<string, ((message: any) => void) | null> = Object.create(null);
	let stream: any = null;
	let relayed = false;

	/** Rebuild the error an envelope names, so both transports throw the same class. */
	const fail = (error: any, status: number): InvokeFailure =>
		new InvokeFailure(
			typeof error?.code === "string" ? error.code : "handler-error",
			typeof error?.message === "string" ? error.message : "invoke failed",
			typeof error?.status === "number" ? error.status : status,
			typeof error?.requires === "string" ? error.requires : undefined,
		);

	// The content world owns the stream and the token, so this world only names the events it
	// wants, batched per tick (see `subscribe-batch.ts`: one message per startup burst, and only the
	// names added since the last flush, so the total work is O(n) not O(n²)).
	const batch = batchFactory(scope, doc, {
		onAnswer,
		onEvent,
		markRelayed: () => {
			relayed = true;
		},
		isRelayed: () => relayed,
	});
	const askWorld = batch.ask;

	const half = (async (plugin: string, command: string, args?: unknown) => {
		const binary = args instanceof Uint8Array;
		if (hasRealm) {
			const forwarded = binary
				? { [BINARY_ARG]: binaryText(args as Uint8Array) }
				: args === undefined
					? null
					: args;
			const reply = await realmCall(plugin, command, forwarded);
			if (reply?.ok === true) {
				onAnswer(200);
				return revive(reply.result, 0);
			}
			// `error.status` is wire data: a string "200" must not coerce into a successful
			// handshake. An invalid status is a refusal, and status 0 means no transport answered,
			// so neither is allowed to settle `ready`.
			const raw = reply?.error?.status;
			const status = typeof raw === "number" ? raw : 400;
			if (status !== 0) onAnswer(status, reply?.error?.message);
			throw fail(reply?.error, status);
		}
		const fetchImpl = scope.fetch ?? (globalThis as any).fetch;
		if (typeof fetchImpl !== "function") {
			throw new InvokeFailure("no-fetch", "this page has no fetch()", 0);
		}
		// Only a Uint8Array argument takes the binary route; every other call keeps the JSON
		// body byte-for-byte. The command and routing hint move to the query, as the route expects.
		const target = binary
			? `${base}/_crust/invoke?plugin=${encodeURIComponent(plugin)}&command=${encodeURIComponent(command)}${label ? `&window=${encodeURIComponent(label)}` : ""}`
			: `${base}/_crust/invoke`;
		const response = await fetchImpl.call(scope, target, {
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": binary ? "application/octet-stream" : "application/json",
			},
			body: binary
				? args
				: JSON.stringify({
						plugin,
						command,
						args: args === undefined ? null : args,
						window: label ?? null,
					}),
		});
		const status = response.status;
		const text = await response.text();
		let body: any;
		try {
			body = JSON.parse(text);
		} catch {
			body = undefined;
		}
		// A parsed `ok:true` envelope proves reachability even when a typed failure chose a 4xx:
		// the command failed, the bridge did not. Only a refusal body (`ok !== true`) may reject
		// `ready`, with that body's status and reason.
		onAnswer(body?.ok === true ? 200 : status, body?.error?.message ?? body?.error?.code);
		if (body === undefined) {
			throw new InvokeFailure(
				"bad-response",
				`bridge returned non-json (${status}): ${String(text).slice(0, 200)}`,
				status,
			);
		}
		if (!body || body.ok !== true) throw fail(body?.error, status);
		return revive(body.result, 0);
	}) as InvokeHalf & { detach(event: string): void };

	half.attach = (event: string) => {
		if (event in asked) return;
		asked[event] = null;
		if (hasRealm) {
			askWorld(event);
			return;
		}
		bind(event);
	};
	/** Bind one listener to the live stream; a name asked for before it opened is bound by connect. */
	const bind = (event: string) => {
		if (!stream || asked[event]) return;
		asked[event] = (message: any) => onEvent(event, message?.data);
		stream.addEventListener(event, asked[event]!);
	};

	/** The last page unsubscribe drops the stream listener and the name, so a re-listen re-attaches. */
	half.detach = (event: string) => {
		if (asked[event]) stream?.removeEventListener?.(event, asked[event]!);
		delete asked[event];
		if (hasRealm) batch.detach(event);
	};

	half.connect = () => {
		// Something must always want the handshake frame, or `ready` never settles. `attach`
		// already asked for it when it was new; asking again here would repeat the name.
		half.attach("crust:ready");
		if (hasRealm) return;
		const EventSourceImpl = scope.EventSource ?? (globalThis as any).EventSource;
		if (typeof EventSourceImpl !== "function") return;
		try {
			// EventSource cannot set headers, so the token goes in the query string.
			stream = new EventSourceImpl(
				`${base}/_crust/events?token=${encodeURIComponent(String(token ?? ""))}`,
			);
		} catch {
			return;
		}
		// EventSource reconnects by itself, and `ready` stays pending until a frame arrives: the
		// stream is not open until it is.
		stream.onerror = () => {};
		for (const event of Object.keys(asked)) bind(event);
	};

	return half;
}
