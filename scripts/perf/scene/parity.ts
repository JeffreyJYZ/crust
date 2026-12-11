/**
 * Frame-0 parity: hash the readback bytes, compare them, and decide whether the two stacks drew
 * the same image. Byte equality is not the test: the spec allows a mean absolute difference of
 * up to 2 levels of 255, because a half-float bloom composite and an RGBA8 one round differently.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import type { FrameReadback } from "./schema.ts";

/** Levels of 255, from `scene-spec.md`. Above this the comparison is void, not a ranking. */
export const TOLERANCE = 2;

export interface Pixels {
	width: number;
	height: number;
	/** Tight RGBA, 4 bytes per pixel, no padding. */
	bytes: Uint8Array;
}

export interface ParityVerdict {
	sameImage: boolean;
	meanAbsDiff: number;
	recordedMatch: boolean;
	aSha256: string;
	bSha256: string;
	reason: string;
}

export const sha256 = (bytes: Uint8Array): string =>
	createHash("sha256").update(bytes).digest("hex");

/** Binary PPM (`P6`, maxval 255) to RGBA, so a PPM readback can meet a raw one. */
export function parsePpm(bytes: Uint8Array): Pixels {
	const text = new TextDecoder("latin1").decode(bytes);
	const match = /^P6\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(text);
	if (match === null) throw new Error("not a binary PPM (P6) readback");
	const width = Number(match[1]);
	const height = Number(match[2]);
	const maxval = Number(match[3]);
	if (maxval !== 255) throw new Error(`PPM maxval ${maxval}, expected 255`);
	const offset = match[0].length;
	const source = bytes.subarray(offset);
	if (source.length < width * height * 3) throw new Error("PPM pixel data is short");
	const out = new Uint8Array(width * height * 4);
	for (let pixel = 0; pixel < width * height; pixel += 1) {
		out[pixel * 4] = source[pixel * 3] ?? 0;
		out[pixel * 4 + 1] = source[pixel * 3 + 1] ?? 0;
		out[pixel * 4 + 2] = source[pixel * 3 + 2] ?? 0;
		out[pixel * 4 + 3] = 255;
	}
	return { width, height, bytes: out };
}

export function decodePixels(bytes: Uint8Array, readback: FrameReadback): Pixels {
	if (readback.format === "ppm") return parsePpm(bytes);
	const expected = readback.width * readback.height * 4;
	if (bytes.length !== expected) {
		throw new Error(
			`raw readback is ${bytes.length} bytes, expected ${expected} (4 per pixel)`,
		);
	}
	return { width: readback.width, height: readback.height, bytes };
}

/** Load a readback from an inline base64 payload or a file beside the result JSON. */
export async function loadReadback(
	readback: FrameReadback,
	resultFile: string,
): Promise<Uint8Array> {
	if (readback.base64 !== undefined) return Buffer.from(readback.base64, "base64");
	if (readback.path === undefined) throw new Error("readback has neither base64 nor path");
	const base = dirname(resultFile);
	return new Uint8Array(
		await readFile(isAbsolute(readback.path) ? readback.path : resolve(base, readback.path)),
	);
}

/** Mean absolute difference over every byte, in levels of 255. */
export function meanAbsDiff(a: Pixels, b: Pixels): number {
	if (a.width !== b.width || a.height !== b.height) {
		throw new Error(`frames differ in size: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
	}
	if (a.bytes.length !== b.bytes.length) throw new Error("frames differ in byte length");
	let total = 0;
	for (let index = 0; index < a.bytes.length; index += 1) {
		total += Math.abs((a.bytes[index] ?? 0) - (b.bytes[index] ?? 0));
	}
	return total / a.bytes.length;
}

/**
 * The parity verdict. A recorded hash that does not match its own bytes is an integrity failure,
 * not a visual mismatch, and it voids the comparison either way.
 */
export function parityVerdict(a: Pixels, aSha: string, b: Pixels, bSha: string): ParityVerdict {
	const aActual = sha256(a.bytes);
	const bActual = sha256(b.bytes);
	const recordedMatch = aActual === aSha && bActual === bSha;
	let mean: number;
	try {
		mean = meanAbsDiff(a, b);
	} catch (error) {
		return {
			sameImage: false,
			meanAbsDiff: Number.NaN,
			recordedMatch,
			aSha256: aActual,
			bSha256: bActual,
			reason: String(error),
		};
	}
	if (!recordedMatch) {
		return {
			sameImage: false,
			meanAbsDiff: mean,
			recordedMatch,
			aSha256: aActual,
			bSha256: bActual,
			reason: "a recorded SHA-256 does not match its own readback bytes",
		};
	}
	const sameImage = mean <= TOLERANCE;
	return {
		sameImage,
		meanAbsDiff: mean,
		recordedMatch,
		aSha256: aActual,
		bSha256: bActual,
		reason: sameImage
			? `mean absolute difference ${mean.toFixed(3)} <= ${TOLERANCE}`
			: `mean absolute difference ${mean.toFixed(3)} > ${TOLERANCE}`,
	};
}
