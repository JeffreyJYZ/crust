import { describe, expect, test } from "bun:test";

import { ConfigError, type TestingActivation, validateConfig } from "@/config";

const base = {
	app: { id: "dev.crust.testing", name: "Testing", version: "0.0.0" },
	windows: [{ label: "main" }],
};

function withTesting(testing: unknown): unknown {
	return { ...base, testing };
}

describe("testing.activation", () => {
	test("accepts each of the four modes", () => {
		for (const mode of ["never", "on-demand", "inherit", "always"] as const) {
			expect(validateConfig(withTesting({ activation: mode })).testing?.activation).toBe(
				mode as TestingActivation,
			);
		}
	});

	test("the old names are accepted as aliases and rewritten to the new ones", () => {
		expect(validateConfig(withTesting({ activation: "none" })).testing?.activation).toBe(
			"never",
		);
		expect(validateConfig(withTesting({ activation: "auto" })).testing?.activation).toBe(
			"inherit",
		);
	});

	test("an absent section and an absent key are valid, so the default stays the platform's", () => {
		expect(validateConfig(base).testing).toBeUndefined();
		expect(validateConfig(withTesting({})).testing?.activation).toBeUndefined();
	});

	test("refuses anything else by name, naming the key and the accepted set", () => {
		for (const bad of ["sometimes", "Auto", "", 1, null, true]) {
			expect(() => validateConfig(withTesting({ activation: bad }))).toThrow(
				/testing\.activation/,
			);
		}
	});

	test("the refusal lists all four modes and what was there", () => {
		try {
			validateConfig(withTesting({ activation: "sometimes" }));
			throw new Error("expected a ConfigError");
		} catch (error) {
			expect(error).toBeInstanceOf(ConfigError);
			const [issue] = (error as ConfigError).issues;
			expect(issue?.path).toBe("testing.activation");
			expect(issue?.expected).toBe('one of "never", "on-demand", "inherit", "always"');
			expect(issue?.received).toBe('"sometimes"');
		}
	});

	test("refuses an unknown key inside the section", () => {
		expect(() => validateConfig(withTesting({ activation: "inherit", focus: false }))).toThrow(
			/testing\.focus/,
		);
	});
});

describe("testing.space", () => {
	test("accepts own and reads it back", () => {
		expect(validateConfig(withTesting({ space: "own" })).testing?.space).toBe("own");
	});

	test("absent is valid, which is today's window on the current Space", () => {
		expect(validateConfig(base).testing?.space).toBeUndefined();
		expect(validateConfig(withTesting({})).testing?.space).toBeUndefined();
		expect(validateConfig(withTesting({ activation: "never" })).testing?.space).toBeUndefined();
	});

	test("refuses a Space name, a Space id and a shape, naming the key", () => {
		for (const bad of ["user", "4", 4, {}, [], null, true]) {
			expect(() => validateConfig(withTesting({ space: bad }))).toThrow(/testing\.space/);
		}
	});

	test("the refusal names the key, the accepted value and what was there", () => {
		try {
			validateConfig(withTesting({ space: 4 }));
			throw new Error("expected a ConfigError");
		} catch (error) {
			expect(error).toBeInstanceOf(ConfigError);
			const [issue] = (error as ConfigError).issues;
			expect(issue?.path).toBe("testing.space");
			expect(issue?.expected).toBe('one of "own"');
			expect(issue?.received).toBe("4");
		}
	});

	test("both keys are accepted together", () => {
		const config = validateConfig(withTesting({ activation: "never", space: "own" }));
		expect(config.testing?.activation).toBe("never");
		expect(config.testing?.space).toBe("own");
	});
});
