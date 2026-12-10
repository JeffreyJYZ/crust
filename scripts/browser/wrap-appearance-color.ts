import { inflateSync } from "node:zlib";

/** Decode a PNG and return its most common opaque RGB as `#rrggbb`. */
export function dominantColor(png: Uint8Array): string {
	const signature = [137, 80, 78, 71, 13, 10, 26, 10];
	if (!signature.every((b, i) => png[i] === b)) throw new Error("not a PNG");
	let offset = 8;
	let width = 0;
	let height = 0;
	let colour = 0;
	const parts: Uint8Array[] = [];
	while (offset + 8 <= png.length) {
		const length =
			((png[offset] ?? 0) << 24) |
			((png[offset + 1] ?? 0) << 16) |
			((png[offset + 2] ?? 0) << 8) |
			(png[offset + 3] ?? 0);
		const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
		const data = png.subarray(offset + 8, offset + 8 + length);
		if (type === "IHDR") {
			width =
				((data[0] ?? 0) << 24) |
				((data[1] ?? 0) << 16) |
				((data[2] ?? 0) << 8) |
				(data[3] ?? 0);
			height =
				((data[4] ?? 0) << 24) |
				((data[5] ?? 0) << 16) |
				((data[6] ?? 0) << 8) |
				(data[7] ?? 0);
			colour = data[9] ?? 0;
		} else if (type === "IDAT") parts.push(data);
		else if (type === "IEND") break;
		offset += 12 + length;
	}
	const channels = colour === 6 ? 4 : colour === 2 ? 3 : 0;
	if (channels === 0) throw new Error("unsupported PNG");
	const total = parts.reduce((n, p) => n + p.length, 0);
	const buf = new Uint8Array(total);
	let at = 0;
	for (const p of parts) {
		buf.set(p, at);
		at += p.length;
	}
	const raw = inflateSync(buf);
	const stride = width * channels;
	const out = new Uint8Array(height * stride);
	let pos = 0;
	for (let y = 0; y < height; y++) {
		const filter = raw[pos++] ?? 0;
		for (let x = 0; x < stride; x++) {
			const cur = raw[pos + x] ?? 0;
			const left = x >= channels ? (out[y * stride + x - channels] ?? 0) : 0;
			const up = y > 0 ? (out[(y - 1) * stride + x] ?? 0) : 0;
			const corner = x >= channels && y > 0 ? (out[(y - 1) * stride + x - channels] ?? 0) : 0;
			let value = cur;
			if (filter === 1) value = (cur + left) & 255;
			else if (filter === 2) value = (cur + up) & 255;
			else if (filter === 3) value = (cur + ((left + up) >> 1)) & 255;
			else if (filter === 4) {
				const p = left + up - corner;
				const pa = Math.abs(p - left);
				const pb = Math.abs(p - up);
				const pc = Math.abs(p - corner);
				value = (cur + (pa <= pb && pa <= pc ? left : pb <= pc ? up : corner)) & 255;
			}
			out[y * stride + x] = value;
		}
		pos += stride;
	}
	const counts = new Map<number, number>();
	for (let i = 0; i < width * height; i++) {
		const r = out[i * channels] ?? 0;
		const g = out[i * channels + 1] ?? 0;
		const b = out[i * channels + 2] ?? 0;
		const a = channels === 4 ? (out[i * channels + 3] ?? 0) : 255;
		if (a < 128) continue;
		const key = (r << 16) | (g << 8) | b;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	let best = 0;
	let bestCount = 0;
	for (const [key, count] of counts) {
		if (count > bestCount) {
			best = key;
			bestCount = count;
		}
	}
	const r = (best >> 16) & 0xff;
	const g = (best >> 8) & 0xff;
	const b = best & 0xff;
	return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}