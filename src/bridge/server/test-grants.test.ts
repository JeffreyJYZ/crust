/**
 * Test-run grant augmentation: identity outside a gated run, and exactly `testing:*` plus
 * `window:capture` inside one, for declared labels only. Env records are passed explicitly,
 * never through `process.env`, so the runner's own variables cannot open the gate.
 */

import { describe, expect, test } from "bun:test";
import type { SecurityConfig } from "../../config/types.ts";
import { compileCapabilities } from "./capabilities.ts";
import { augmentSecurityForTestRun } from "./test-grants.ts";

const TEST_ENV = { CRUST_TEST: "1" };

function scaffoldSecurity(): SecurityConfig {
	return {
		capabilities: [{ name: "app", actions: ["app:greet"] }],
		grants: { main: ["app"] },
	};
}

describe("augmentSecurityForTestRun", () => {
	test("gate off is identity, byte for byte", () => {
		for (const env of [{}, { NODE_ENV: "test" }, { CRUST_TEST: "0" }]) {
			const security = scaffoldSecurity();
			const before = JSON.stringify(security);
			const result = augmentSecurityForTestRun(security, [{ label: "main" }], env);
			expect(result).toBe(security);
			expect(JSON.stringify(result)).toBe(before);
		}
	});

	test("gate on adds `testing:*` and `window:capture` to a declared label", () => {
		const security = scaffoldSecurity();
		const before = JSON.stringify(security);
		const windows = [{ label: "main" }, { label: "settings" }];
		const result = augmentSecurityForTestRun(security, windows, TEST_ENV);
		expect(result).not.toBe(security);
		expect(JSON.stringify(security)).toBe(before);
		expect(result?.capabilities).toContainEqual({
			name: "crust-test",
			actions: ["testing:*", "window:capture"],
		});
		expect(result?.grants?.main).toContain("crust-test");
		expect(result?.grants?.settings).toEqual(["crust-test"]);

		const compiled = compileCapabilities(result);
		expect(compiled.open).toBe(false);
		expect(compiled.allows("main", "testing:query")).toBe(true);
		expect(compiled.allows("main", "window:capture")).toBe(true);
		expect(compiled.allows("main", "app:greet")).toBe(true);
		expect(compiled.allows("main", "window:create")).toBe(false);
		expect(compiled.allows("settings", "testing:query")).toBe(true);
		expect(compiled.allows("settings", "window:capture")).toBe(true);
		expect(compiled.allows("settings", "app:greet")).toBe(false);
	});

	test("gate on adds nothing to an undeclared label", () => {
		const result = augmentSecurityForTestRun(scaffoldSecurity(), [{ label: "main" }], TEST_ENV);
		expect(result?.grants).not.toHaveProperty("ghost");
		const compiled = compileCapabilities(result);
		expect(compiled.allows("ghost", "testing:query")).toBe(false);
		expect(compiled.allows("ghost", "window:capture")).toBe(false);
		expect(compiled.actionsFor("ghost")).toEqual([]);
	});

	test("no `capabilities` key stays absent and open", () => {
		const security: SecurityConfig = { grants: { main: ["app"] } };
		const result = augmentSecurityForTestRun(security, [{ label: "main" }], TEST_ENV);
		expect(result).toBe(security);
		expect(result).not.toHaveProperty("capabilities");
		expect(compileCapabilities(result).open).toBe(true);
		expect(augmentSecurityForTestRun(undefined, [{ label: "main" }], TEST_ENV)).toBe(undefined);
		const empty: SecurityConfig = { capabilities: [], grants: { main: ["app"] } };
		expect(augmentSecurityForTestRun(empty, [{ label: "main" }], TEST_ENV)).toBe(empty);
		expect(compileCapabilities(empty).open).toBe(true);
	});

	test("production ignores the gate", () => {
		// Both test signals cleared: no `CRUST_TEST`, and `NODE_ENV` is production, not test.
		for (const env of [{ NODE_ENV: "production" }, {}]) {
			const security = scaffoldSecurity();
			const result = augmentSecurityForTestRun(security, [{ label: "main" }], env);
			expect(result).toBe(security);
			expect(compileCapabilities(result).allows("main", "testing:query")).toBe(false);
		}
	});
});
