/**
 * Minimal PNG writer for the scene readback, so the repo keeps a small image instead of a 36.9 MB
 * raw dump. Box-downsamples by an integer factor, then writes one 8-bit RGB PNG with filter 0 and a
 * single IDAT. `node:zlib`'s deflate is the only compressor needed.
 */
import { deflateSync } from "node:zlib";

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n += 1) {
		let c = n;
		for (let k = 0; k < 8; k += 1)
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(bytes: Uint8Array): number {
	let c = 0xffffffff;
	for (const byte of bytes)
		c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	const crcInput = out.subarray(4, 8 + data.length);
	view.setUint32(8 + data.length, crc32(crcInput));
	return out;
}

export interface Image {
	width: number;
	height: number;
	rgb: Uint8Array;
}

/** Box-average an RGBA image down by `factor`, dropping alpha. */
export function downsample(
	rgba: Uint8Array,
	width: number,
	height: number,
	factor: number,
): Image {
	const outW = Math.floor(width / factor);
	const outH = Math.floor(height / factor);
	const rgb = new Uint8Array(outW * outH * 3);
	const area = factor * factor;
	for (let y = 0; y < outH; y += 1) {
		for (let x = 0; x < outW; x += 1) {
			let r = 0;
			let g = 0;
			let b = 0;
			for (let dy = 0; dy < factor; dy += 1) {
				const row = (y * factor + dy) * width;
				for (let dx = 0; dx < factor; dx += 1) {
					const at = (row + x * factor + dx) * 4;
					r += rgba[at] as number;
					g += rgba[at + 1] as number;
					b += rgba[at + 2] as number;
				}
			}
			const to = (y * outW + x) * 3;
			rgb[to] = Math.round(r / area);
			rgb[to + 1] = Math.round(g / area);
			rgb[to + 2] = Math.round(b / area);
		}
	}
	return { width: outW, height: outH, rgb };
}

export function encodePng(image: Image): Uint8Array {
	const stride = image.width * 3;
	const raw = new Uint8Array((stride + 1) * image.height);
	for (let y = 0; y < image.height; y += 1) {
		const at = y * (stride + 1);
		raw[at] = 0;
		raw.set(image.rgb.subarray(y * stride, (y + 1) * stride), at + 1);
	}
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, image.width);
	view.setUint32(4, image.height);
	header[8] = 8;
	header[9] = 2;
	header[10] = 0;
	header[11] = 0;
	header[12] = 0;
	const parts = [
		new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", new Uint8Array(deflateSync(raw, { level: 9 }))),
		chunk("IEND", new Uint8Array(0)),
	];
	const total = parts.reduce((sum, part) => sum + part.length, 0);
	const out = new Uint8Array(total);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
