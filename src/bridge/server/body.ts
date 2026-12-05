/**
 * The body reader, split out of `invoke.ts` when the invoke log pushed that file past the line cap.
 *
 * `content-length` is only a client claim: a chunked POST omits it, so the cap has to be applied
 * while streaming or the whole body is buffered first. Counting raw bytes also catches the
 * multibyte case a UTF-16 `text.length` check misses.
 */

import { CrustError } from "../errors";

/** Bodies over this size are refused before parsing, as the probe measured. */
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * How long a body may go without delivering a byte before the read is abandoned (B4).
 *
 * The admission permit is taken before the first byte and released when the response leaves, so a
 * client that sends headers and then stalls used to hold that slot until Bun's `idleTimeout: 0`  - 
 * which is forever. 32 such requests deny service to one window's token and 48 deny the bridge. A
 * chunked upload that is genuinely slow still arrives well inside this window; a body that has
 * stopped arriving is not a body.
 */
export const BODY_IDLE_TIMEOUT_MS = 10_000;

/** The refusal a stalled body becomes, so a page sees a typed failure rather than a hang. */
export function bodyTimeoutError(): CrustError {
	return new CrustError("bad-request", "request body stalled: no bytes arrived in time");
}

/**
 * Read one body chunk, or give up after `idleMs`. `Cancel` is what makes the wait finite: a JSON
 * body in flight has nothing to cancel, so the abort signal is the only lever, and a body that is
 * genuinely gone never resolves on its own.
 */
/**
 * What this file needs from a reader, stated structurally: Bun's global `ReadableStreamDefaultReader`
 * and the DOM's disagree on `readMany`, and a body reader is only ever read, cancelled or unlocked.
 */
interface BodyReader {
	read(): Promise<BodyChunk>;
	cancel(reason?: unknown): Promise<void>;
	releaseLock(): void;
}

/** One chunk as the reader produces it. */
type BodyChunk = { done: false; value: Uint8Array } | { done: true; value?: undefined };

async function readWithin(reader: BodyReader, idleMs: number): Promise<BodyChunk> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(bodyTimeoutError()), idleMs);
	});
	try {
		return await Promise.race([reader.read(), deadline]);
	} finally {
		clearTimeout(timer);
	}
}

export async function readCappedBody(
	request: Request,
	idleMs: number = BODY_IDLE_TIMEOUT_MS,
): Promise<Uint8Array> {
	const body = request.body;
	if (!body) return new Uint8Array(0);
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			let chunk: BodyChunk;
			try {
				chunk = await readWithin(reader, idleMs);
			} catch (error) {
				// A body that stopped arriving leaves its stream open: cancel it, or the slot this
				// request holds is released but the transfer is still attached to the connection.
				await reader.cancel().catch(() => {});
				throw error;
			}
			if (chunk.done) break;
			total += chunk.value.byteLength;
			if (total > MAX_BODY_BYTES) {
				await reader.cancel();
				throw new CrustError("too-large", "payload too large");
			}
			chunks.push(chunk.value);
		}
	} finally {
		reader.releaseLock();
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

/** The wire size of a result or an argument, for `bytesIn`/`bytesOut`. Never throws. */
export function byteLengthOf(value: unknown): number {
	if (value === undefined || value === null) return 0;
	if (value instanceof Uint8Array) return value.byteLength;
	if (typeof value === "string") return Buffer.byteLength(value);
	try {
		const text = JSON.stringify(value);
		return typeof text === "string" ? Buffer.byteLength(text) : 0;
	} catch {
		return 0;
	}
}
