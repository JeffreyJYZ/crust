/**
 * The numeric `crust wrap` caps, `--depth`, `--max-pages` and `--max-bytes`.
 *
 * cac parses a bare `3` into the number 3, so a validator that demands a string refused every
 * valid value. Both shapes are accepted now, and a decimal, an exponent, a negative or an empty
 * value is still refused. The CLI half lives in `cli-cap.test.ts`, through the real entry point.
 */
import { describe, expect, test } from "bun:test";
import { translate, validate } from "./argv.ts";

describe("numeric wrap caps", () => {
	test("a number from cac and a digit string both translate", () => {
		const numeric = translate("wrap", undefined, { depth: 1, maxPages: 3, maxBytes: 1000 });
		expect([numeric.depth, numeric.maxPages, numeric.maxBytes]).toEqual([1, 3, 1000]);
		const textual = translate("wrap", undefined, { maxPages: "3", maxBytes: "1000" });
		expect([textual.maxPages, textual.maxBytes]).toEqual([3, 1000]);
	});

	test("a repeated flag keeps its last value, in either shape", () => {
		const repeated = translate("wrap", undefined, { maxPages: [2, 3] });
		expect(repeated.maxPages).toBe(3);
		expect(validate("wrap", [], { maxPages: [2, 3] })).toBeUndefined();
	});

	test("each cap accepts both shapes, and each is refused on a non-wrap command", () => {
		for (const key of ["depth", "maxPages", "maxBytes"] as const) {
			expect(validate("wrap", [], { [key]: 1 })).toBeUndefined();
			expect(validate("wrap", [], { [key]: "1" })).toBeUndefined();
			expect(validate("init", [], { [key]: "1" })).toMatch(/only applies to wrap/);
		}
	});

	test("a non-numeric value is refused by name, string or number alike", () => {
		expect(validate("wrap", [], { maxPages: "abc" })).toBe(
			'--max-pages needs a whole number, got "abc"',
		);
		expect(validate("wrap", [], { maxPages: 1.5 })).toBe(
			'--max-pages needs a whole number, got "1.5"',
		);
		// An un-parsed exponent is still a string here; through the CLI mri would have widened it,
		// which is why the raw-token check below only guards the empty value it cannot represent.
		expect(validate("wrap", [], { maxPages: "1e3" })).toBe(
			'--max-pages needs a whole number, got "1e3"',
		);
	});

	test("empty, negative and missing values are still refused", () => {
		expect(validate("wrap", [], { maxPages: "" })).toBe(
			'--max-pages needs a whole number, got ""',
		);
		// cac turns an empty token into 0, so the validator reads the raw token to keep it refused.
		expect(validate("wrap", [], { depth: 0 }, ["wrap", "https://x/", "--depth", ""])).toBe(
			'--depth needs a whole number, got ""',
		);
		expect(validate("wrap", [], { maxPages: -1 })).toBe("--max-pages must be at least 1");
		expect(validate("wrap", [], { depth: -1 })).toBe("--depth must be at least 0");
		expect(validate("wrap", [], { maxPages: true })).toMatch(/needs a value/);
	});
});
