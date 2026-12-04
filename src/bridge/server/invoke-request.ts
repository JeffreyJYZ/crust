/**
 * The request half of `POST /_crust/invoke`, split out of `invoke.ts` when one file held two
 * concerns and crossed the line cap: this side reads the body (JSON or binary), names the plugin and
 * command, calls the runner, and turns either into a response. The runner and its log record stay in
 * `invoke.ts`.
 */

import { asWindowLabel } from "../window-identity.ts";
import { CrustError } from "../errors";
import { type RequestLimiter, UNLIMITED } from "./concurrency.ts";
import type { Run } from "./invoke.ts";
import { byteLengthOf, BODY_IDLE_TIMEOUT_MS, MAX_BODY_BYTES, readCappedBody } from "./body.ts";
import { encodeResult } from "./bytes.ts";
import { resultStatus } from "./failure-status.ts";
import { errorResponse, jsonResponse } from "./http.ts";

export { MAX_BODY_BYTES } from "./body.ts";

export async function invokeRequest(
	request: Request,
	url: URL,
	run: Run,
	cors?: Record<string, string>,
	/** The label bound to the presented credential, from the document route. */
	authority?: string,
	/** The presenting token itself, forwarded to handlers as their stable per-page identity. */
	credential?: string,
	/** Admission limiter supplied by a started bridge. */
	limiter: RequestLimiter = UNLIMITED,
	/** How long the body may stall before its admission slot is released (B4). */
	bodyIdleMs: number = BODY_IDLE_TIMEOUT_MS,
	/** The validated origin of the calling document, forwarded to the handler as `ctx.origin`. */
	origin?: string,
): Promise<Response> {
	try {
		// Take the permit before reading a byte: the capability gate stays after parsing, because
		// the command is in the body, and the admission limit is what protects that parse.
		const release = await limiter.acquire(credential ?? "");
		try {
			const declared = Number(request.headers.get("content-length") ?? "0");
			if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
				throw new CrustError("too-large", "payload too large");
			}

			const contentType = request.headers.get("content-type") ?? "";
			const isBinary = contentType.length > 0 && !contentType.includes("json");

			if (isBinary) {
				// Binary form: the body is the argument, the command rides in the
				// query string. One route carries both payload kinds, and the
				// 1 MB binary path measured 1.8 ms.
				const plugin = url.searchParams.get("plugin");
				const command = url.searchParams.get("command");
				if (plugin === null || command === null) {
					throw new CrustError(
						"bad-request",
						"binary invoke needs ?plugin= and ?command=",
					);
				}
				const bytes = await readCappedBody(request, bodyIdleMs);
				// The binary form has no JSON body to carry a field, so the routing hint rides in the query.
				const routing = asWindowLabel(url.searchParams.get("window"));
				const result = await run(
					plugin,
					command,
					bytes,
					routing,
					authority,
					bytes.byteLength,
					credential,
					origin,
				);
				return jsonResponse(
					{ ok: true, result: encodeResult(result) },
					resultStatus(result),
					cors,
				);
			}

			const text = new TextDecoder().decode(await readCappedBody(request, bodyIdleMs));
			const sizeIn = byteLengthOf(text);
			let parsed: { plugin?: unknown; command?: unknown; args?: unknown; window?: unknown };
			try {
				parsed = JSON.parse(text) as {
					plugin?: unknown;
					command?: unknown;
					args?: unknown;
					window?: unknown;
				};
			} catch {
				throw new CrustError("bad-json", "body is not json");
			}
			if (typeof parsed.plugin !== "string" || typeof parsed.command !== "string") {
				throw new CrustError("bad-request", "body needs { plugin, command, args }");
			}
			const result = await run(
				parsed.plugin,
				parsed.command,
				parsed.args,
				asWindowLabel(parsed.window),
				authority,
				sizeIn,
				credential,
				origin,
			);
			return jsonResponse(
				{ ok: true, result: encodeResult(result) },
				resultStatus(result),
				cors,
			);
		} finally {
			release();
		}
	} catch (error) {
		return errorResponse(error, cors);
	}
}
