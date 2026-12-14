/**
 * `--seconds` is `crust test`'s own flag: named to match `crust perf record
 * --seconds`, refused by name on every other command, and never defaulted off
 * a malformed value. The translation half is pinned too, so the parsed value
 * and the positional test file reach the command as the run uses them.
 */
import { describe, expect, test } from "bun:test";
import { translate, validate } from "../argv.ts";

describe("crust test arguments", () => {
	test("--seconds is accepted on test only", () => {
		expect(validate("test", [], { seconds: 30 })).toBeUndefined();
		expect(validate("test", [], { seconds: "30" })).toBeUndefined();
		for (const command of ["dev", "build", "init", "package", "doctor"] as const) {
			expect(validate(command, [], { seconds: 30 })).toBe("--seconds only applies to test");
		}
	});

	test("a missing, empty, non-whole or under-one deadline is refused by name", () => {
		expect(validate("test", [], { seconds: true })).toBe("--seconds needs a value");
		expect(validate("test", [], { seconds: "" })).toBe(
			'--seconds needs a whole number, got ""',
		);
		expect(validate("test", [], { seconds: "abc" })).toBe(
			'--seconds needs a whole number, got "abc"',
		);
		expect(validate("test", [], { seconds: 1.5 })).toBe(
			'--seconds needs a whole number, got "1.5"',
		);
		expect(validate("test", [], { seconds: 0 })).toBe("--seconds must be at least 1");
		expect(validate("test", [], { seconds: 0 }, ["test", "--seconds", ""])).toBe(
			'--seconds needs a whole number, got ""',
		);
	});

	test("the positional names the test file, and an extra positional is refused", () => {
		expect(translate("test", "spec/app.test.ts", {}).testFile).toBe("spec/app.test.ts");
		expect(translate("test", undefined, { seconds: 30 }).seconds).toBe(30);
		expect(translate("test", undefined, {}).seconds).toBeUndefined();
		expect(validate("test", ["a.ts", "b.ts"], {})).toBe("unexpected argument b.ts");
	});
});
