#!/usr/bin/env bun
/**
 * Regenerate the comparison fixtures. Run it after changing the canonical shape:
 *
 *   bun run scripts/perf/scene/fixtures/make.ts
 *
 * The readbacks are 4x4 RGBA (64 bytes) with an inline base64 payload, so the fixtures are text
 * and the parity maths is exercised on real bytes. The `differs` pair shifts every red channel by
 * 16, a mean absolute difference of 4 levels: twice the 2/255 tolerance.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";

const WIDTH = 4;
const HEIGHT = 4;
const here = import.meta.dir;

const pixels = (redShift: number): Uint8Array => {
	const bytes = new Uint8Array(WIDTH * HEIGHT * 4);
	for (let y = 0; y < HEIGHT; y += 1) {
		for (let x = 0; x < WIDTH; x += 1) {
			const at = (y * WIDTH + x) * 4;
			bytes[at] = 40 + x * 30 + redShift;
			bytes[at + 1] = 60 + y * 30;
			bytes[at + 2] = 128;
			bytes[at + 3] = 255;
		}
	}
	return bytes;
};

const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const readback = (shift: number) => {
	const bytes = pixels(shift);
	return {
		sha256: digest(bytes),
		width: WIDTH,
		height: HEIGHT,
		format: "raw",
		base64: Buffer.from(bytes).toString("base64"),
	};
};

const variant = (
	name: string,
	p50: number,
	p95: number,
	p99: number,
	max: number,
	over16: number,
	over33: number,
	latP50: number,
	halfFloat: boolean,
	drawCalls: number,
) => ({
	name,
	frames: 600,
	cost: { p50, p95, p99, max },
	over16_7: over16,
	over33,
	latency: { p50: latP50, p95: latP50 * 1.9, samples: 200 },
	halfFloat,
	drawCalls,
});

const webkitStack = (shift: number) => ({
	stack: "webkit",
	load: { start: 1.1, end: 1.2 },
	readbackKind: "default-framebuffer",
	completion: "gl.finish+readPixels",
	latencyKind: "handler-to-frame-start",
	parity: readback(shift),
	variants: [
		variant("batched", 11.2, 14.8, 17.4, 24.6, 38, 0, 4.1, false, 8),
		variant("unbatched", 18.9, 24.2, 31.0, 44.1, 430, 96, 5.3, false, 2007),
	],
});

const metalStack = (shift: number, halfFloat = true) => ({
	stack: "metal",
	load: { start: 1.15, end: 1.22 },
	readbackKind: "private-texture",
	completion: "waitUntilCompleted",
	latencyKind: "handler-to-present",
	parity: readback(shift),
	variants: [
		variant("batched", 8.4, 10.9, 12.6, 19.8, 4, 0, 3.2, halfFloat, 8),
		variant("unbatched", 13.7, 17.9, 22.4, 36.2, 210, 18, 4.0, halfFloat, 2007),
	],
});

/** Strip required fields on the metal side so the comparator has to refuse rather than guess. */
const damagedMetal = () => {
	const metal = metalStack(0);
	const batched = metal.variants[0];
	if (batched === undefined) throw new Error("metal fixture lost its batched variant");
	const cost = batched.cost as Record<string, unknown>;
	delete cost.p95;
	delete cost.p99;
	const unbatched = metal.variants[1];
	if (unbatched !== undefined) delete (unbatched as Record<string, unknown>).over33;
	return metal;
};

const write = async (name: string, file: string, data: unknown): Promise<void> => {
	await Bun.write(join(here, name, file), `${JSON.stringify(data, null, "\t")}\n`);
};

await write("matching", "webkit.json", webkitStack(0));
await write("matching", "metal.json", metalStack(0));
await write("differs", "webkit.json", webkitStack(0));
await write("differs", "metal.json", metalStack(16));
await write("missing-fields", "webkit.json", webkitStack(0));
await write("missing-fields", "metal.json", damagedMetal());
console.log("fixtures: wrote matching, differs, missing-fields");
