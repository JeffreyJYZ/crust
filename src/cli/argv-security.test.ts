/**
 * Two argv regressions: a repeated string flag must not fall back to the current directory,
 * and a token after `--` must reach the command instead of crust's own help.
 */
import { describe, expect, test } from "bun:test";
import { globalFlags } from "./argv-global.ts";
import { allPositionals, STRING_VALUE_FLAGS, stringValue } from "./argv-values.ts";
import { translate, validate } from "./argv.ts";

describe("repeated string flags", () => {
	test("each string flag keeps its last value", () => {
		expect(stringValue({ dir: ["first", "second"] }, "dir")).toBe("second");
		expect(translate("init", undefined, { dir: ["first", "second"] }).dir).toBe("second");
		expect(translate("dev", undefined, { config: ["a", "b"] }).config).toBe("b");
		expect(translate("dev", undefined, { entry: ["a.ts", "b.ts"] }).entry).toBe("b.ts");
		expect(translate("wrap", undefined, { name: ["a", "b"] }).name).toBe("b");
		expect(translate("wrap", undefined, { icon: ["a.png", "b.png"] }).icon).toBe("b.png");
	});

	test("a non-string final value is refused by name, not defaulted", () => {
		for (const flag of STRING_VALUE_FLAGS) {
			expect(validate("wrap", [], { [flag]: 3 })).toBe(`--${flag} needs a string value`);
			expect(validate("wrap", [], { [flag]: ["ok", 3] })).toBe(
				`--${flag} needs a string value`,
			);
		}
	});
});

describe("post-separator positionals", () => {
	test("tokens after -- join positionals in order", () => {
		expect(allPositionals([], { "--": ["app.ts"] })).toEqual(["app.ts"]);
		expect(allPositionals(["a.ts"], { "--": ["b.ts"] })).toEqual(["a.ts", "b.ts"]);
		expect(allPositionals(["my-app"], {})).toEqual(["my-app"]);
	});

	test("a literal --help or --version after -- is not a global flag", () => {
		expect(globalFlags(["dev", "--", "--help"], { "--": ["--help"] })).toEqual({
			help: false,
			version: false,
		});
		expect(globalFlags(["dev", "--", "--version"], { "--": ["--version"] })).toEqual({
			help: false,
			version: false,
		});
		expect(globalFlags(["dev", "--help"], { help: true })).toEqual({
			help: true,
			version: false,
		});
	});

	test("init's post-separator directory reaches validation and translation", () => {
		const positionals = allPositionals([], { "--": ["my-app"] });
		expect(validate("init", positionals, {})).toBeUndefined();
		expect(translate("init", positionals[0], {}).dir).toBe("my-app");
	});
});
