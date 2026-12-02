/**
 * The page's transport half: one POST, one error shape, and how a result's bytes come back. Split out
 * of `install.ts` because `installCrust` is serialised whole with `Function.prototype.toString()`
 * and had reached the file cap; both halves are composed at inject time by `bootstrap.ts`, so —
 * exactly like `installCrust` — this function may reference nothing from module scope.
 */

import type { DocumentLike, InvokeHalf } from "./invoke-half.ts";
import type { Revive } from "./reviver.ts";
import type * as T from "./types";

export type { DocumentLike, InvokeHalf } from "./invoke-half.ts";

/**
 * Build the page's `call(plugin, command, args)`. `label` is the window identity the page was
 * opened with; it rides on every request as a hint the bridge hands to `window.label`, never as
 * authority — the bearer token is the only credential, so a wrong label can only mislabel the
 * caller.
 *
 * When `scope.crustInvoke` exists, a darwin window installed a content-world bridge: the token lives
 * in a JavaScript world this one cannot read or patch, so this half never touches a credential and
 * only awaits that function. Everywhere else — a Vite dev page, Linux, Windows — it is absent and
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
): InvokeHalf {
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
	const asked: Record<string, boolean> = Object.create(null);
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
	// wants; the frames come back as DOM events and go to the same handler either way. The listener
	// is installed once, on first ask, because two relays would double every frame.
	const askWorld = () => {
		const emit = doc?.dispatchEvent;
		if (typeof emit !== "function" || typeof scope.CustomEvent !== "function") return;
		if (!relayed) {
			relayed = true;
			doc?.addEventListener?.("crust:evt", (message: any) => {
				let frame: any;
				try {
					frame = JSON.parse(message?.detail);
				} catch {
					return;
				}
				if (typeof frame?.event !== "string") return;
				if (frame.event === "crust:ready") onAnswer(200);
				onEvent(frame.event, frame.data);
			});
		}
		emit.call(doc, new scope.CustomEvent("crust:sub", { detail: JSON.stringify(asked) }));
	};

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
	}) as InvokeHalf;

	half.attach = (event: string) => {
		if (asked[event]) return;
		asked[event] = true;
		if (hasRealm) {
			askWorld();
			return;
		}
		bound(event);
	};

	/** Bind one listener to the live stream; a name asked for before it opened is bound by connect. */
	const bound = (event: string) => {
		if (!stream) return;
		stream.addEventListener(event, (message: any) => onEvent(event, message?.data));
	};

	half.connect = () => {
		// Something must always want the handshake frame, or `ready` never settles.
		half.attach("crust:ready");
		if (hasRealm) return askWorld();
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
		for (const event of Object.keys(asked)) bound(event);
	};

	return half;
}
