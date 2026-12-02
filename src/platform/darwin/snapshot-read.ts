/**
 * The second pass over a finished snapshot: the caller names the generation it wants, because one
 * shared picture let a late callback for capture A free the bytes capture B had just written.
 *
 * `id` is the generation the completion reported, so a read answers that capture's own pixels or
 * refuses. A read that did not name its capture would still be able to return the newest picture
 * after the caller's own was released.
 */
import { ptr } from "bun:ffi";
import type { SnapshotNative } from "./snapshot-unit.ts";

/** What the C unit left behind: raw PNG bytes and the numbers measured from them. */
export interface SnapshotBytes {
	width: number;
	height: number;
	scale: number;
	/** One distinct colour and zero differing pixels, measured from the finished bitmap in C. */
	flat: boolean;
	png: Uint8Array;
}

/**
 * Read one generation's picture. Refuses when that capture produced none — which is a different fact
 * from a short copy, and the one the old single-buffer read could not express.
 */
export function readShot(symbols: SnapshotNative, id: number): SnapshotBytes {
	const length = Number(symbols.crust_shot_length(id) ?? -1);
	if (!Number.isFinite(length) || length <= 0) {
		throw new Error(`crust: window.capture produced no PNG bytes for capture ${id}`);
	}
	const buffer = new Uint8Array(length);
	const copied = Number(symbols.crust_shot_read(id, ptr(buffer), buffer.length) ?? -1);
	if (copied !== length) {
		throw new Error(
			`crust: window.capture read ${copied} of ${length} PNG bytes for capture ${id}`,
		);
	}
	const bytes: SnapshotBytes = {
		width: Number(symbols.crust_shot_width(id) ?? 0),
		height: Number(symbols.crust_shot_height(id) ?? 0),
		scale: Number(symbols.crust_shot_scale(id) ?? 0),
		flat: Number(symbols.crust_shot_flat(id) ?? 0) === 1,
		png: buffer,
	};
	// The picture is ours now, so its slot is free for the next capture rather than waiting for the
	// pool to wrap. A read may be repeated before this, which is why the C read is a copy.
	try {
		symbols.crust_shot_forget(id);
	} catch {
		// A unit that cannot forget still bounds at SHOT_PICTURES.
	}
	return bytes;
}
