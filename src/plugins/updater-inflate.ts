/**
 * One zip entry's data, read at its local header and inflated under a hard output limit. The
 * uncompressed size in a central directory is attacker-controlled metadata: it is useful as an
 * early refusal, but the decoder must stop the expansion itself or a small header can allocate a
 * huge buffer before the mismatch is noticed.
 */

import { inflateRawSync } from "node:zlib";

import { ArchiveError } from "./updater-slip";
import { assertRange, LOCAL } from "./updater-zip-bytes";

/** Inflate raw deflate with the output limit enforced by the decoder, not by the header. */
function inflateBounded(raw: Uint8Array, limit: number): Uint8Array {
	if (limit <= 0) {
		throw new ArchiveError(`expands past the ${limit} byte output limit for this archive`);
	}
	try {
		return inflateRawSync(new Uint8Array(raw), { maxOutputLength: limit });
	} catch (error) {
		if ((error as { code?: unknown }).code === "ERR_BUFFER_TOO_LARGE") {
			throw new ArchiveError(`expands past the ${limit} byte output limit for this archive`);
		}
		const reason = error instanceof Error ? error.message : String(error);
		throw new ArchiveError(`has a broken deflate stream: ${reason}`);
	}
}

/** A local header's data offset, inflated when the entry is deflated. */
export function readEntryData(
	bytes: Uint8Array,
	view: DataView,
	at: number,
	size: number,
	method: number,
	declared: number,
	limit: number,
): Uint8Array {
	assertRange(view, at, 30, "a local header");
	if (view.getUint32(at, true) !== LOCAL) {
		throw new ArchiveError("has a damaged local header");
	}
	const nameLength = view.getUint16(at + 26, true);
	const extraLength = view.getUint16(at + 28, true);
	const start = at + 30 + nameLength + extraLength;
	assertRange(view, start, size, "an entry's data");
	const raw = bytes.subarray(start, start + size);
	let data: Uint8Array;
	if (method === 0) {
		if (size > limit) {
			throw new ArchiveError(`expands past the ${limit} byte output limit for this archive`);
		}
		data = raw;
	} else if (method === 8) data = inflateBounded(raw, limit);
	else {
		throw new ArchiveError(
			`uses compression method ${method}, and updater reads stored and deflate`,
		);
	}
	if (data.byteLength > declared) {
		throw new ArchiveError(
			`has an entry inflated to ${data.byteLength} bytes, but its directory declares ${declared}`,
		);
	}
	return data;
}
