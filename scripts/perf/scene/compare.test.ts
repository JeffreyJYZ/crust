import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { type Pixels, meanAbsDiff, parityVerdict, parsePpm, sha256 } from "./parity.ts";
import { compareScene } from "./verdict.ts";

const fixture = (name: string): { webkit: string; metal: string } => ({
	webkit: join(import.meta.dir, "fixtures", name, "webkit.json"),
	metal: join(import.meta.dir, "fixtures", name, "metal.json"),
});

const pixels = (bytes: number[], width = bytes.length / 4): Pixels => ({
	width,
	height: 1,
	bytes: new Uint8Array(bytes),
});

describe("scene comparison fixtures", () => {
	test("a matching pair is ranked, with both stacks and both variants in one table", async () => {
		const files = fixture("matching");
		const outcome = await compareScene(files.webkit, files.metal);
		const text = outcome.lines.join("\n");
		expect(outcome.code).toBe(0);
		expect(text).toContain("SAME IMAGE");
		expect(text).toContain("mean absolute difference 0.000");
		expect(text).not.toContain("VOID");
		for (const token of ["webkit", "metal", "batched", "unbatched"]) {
			expect(text).toContain(token);
		}
		expect(text).toContain("Realistic game reading:");
		expect(text).toContain("Confounds that survive:");
		// The fixture's recorded hashes must match its own bytes, or the fixtures prove nothing.
		expect(text.match(/recorded MISMATCH/g)).toBeNull();
	});

	test("a pair differing beyond 2/255 is void and nothing is ranked", async () => {
		const files = fixture("differs");
		const outcome = await compareScene(files.webkit, files.metal);
		const text = outcome.lines.join("\n");
		expect(outcome.code).toBe(2);
		expect(text).toContain("VOID");
		expect(text).toContain("not the same image");
		expect(text).toContain("comparison is void");
		// No table, no ranking, no realistic reading on a void comparison.
		expect(text).not.toContain("One table");
		expect(text).not.toContain("Realistic game reading:");
	});

	test("missing fields are refused by name, never filled with a zero", async () => {
		const files = fixture("missing-fields");
		const outcome = await compareScene(files.webkit, files.metal);
		const text = outcome.lines.join("\n");
		expect(outcome.code).toBe(1);
		expect(text).toContain("REFUSE");
		expect(text).toContain("metal/batched: p95");
		expect(text).toContain("metal/batched: p99");
		expect(text).toContain("metal/unbatched: over33");
		expect(text).not.toContain("One table");
	});
});

describe("parity maths", () => {
	test("the tolerance is inclusive: 2.0 levels is the same image, above it is not", () => {
		const a = pixels([0, 0, 0, 255]);
		const b = pixels([2, 2, 2, 255]);
		expect(meanAbsDiff(a, b)).toBeCloseTo(1.5, 10);
		const two = pixels([0, 0, 0, 0]);
		const shifted = pixels([2, 2, 2, 2]);
		expect(meanAbsDiff(two, shifted)).toBeCloseTo(2, 10);
		const verdict = parityVerdict(two, sha256(two.bytes), shifted, sha256(shifted.bytes));
		expect(verdict.sameImage).toBe(true);
		const worse = pixels([0, 0, 0, 0]);
		const beyond = pixels([3, 3, 3, 0]);
		const failed = parityVerdict(worse, sha256(worse.bytes), beyond, sha256(beyond.bytes));
		expect(failed.sameImage).toBe(false);
		expect(failed.meanAbsDiff).toBeCloseTo(2.25, 10);
	});

	test("a recorded hash that does not match its bytes voids the comparison", () => {
		const a = pixels([10, 20, 30, 255]);
		const b = pixels([10, 20, 30, 255]);
		const verdict = parityVerdict(a, "0".repeat(64), b, sha256(b.bytes));
		expect(verdict.sameImage).toBe(false);
		expect(verdict.reason).toContain("does not match its own readback");
	});

	test("a binary PPM decodes to RGBA at the same tolerance", () => {
		const header = new TextEncoder().encode("P6\n1 1\n255\n");
		const ppm = new Uint8Array([...header, 10, 20, 30]);
		const decoded = parsePpm(ppm);
		expect([...decoded.bytes]).toEqual([10, 20, 30, 255]);
		const rgba = pixels([12, 20, 30, 255]);
		expect(meanAbsDiff(decoded, rgba)).toBeCloseTo(0.5, 10);
	});

	test("frames of different sizes are an error, not a zero-difference pass", () => {
		const a = pixels([0, 0, 0, 0]);
		const b: Pixels = { width: 2, height: 1, bytes: new Uint8Array(8) };
		expect(() => meanAbsDiff(a, b)).toThrow("differ in size");
	});
});
