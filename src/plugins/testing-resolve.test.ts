import { describe, expect, test } from "bun:test";
import { CrustError } from "../bridge/errors";
import { resolveTestingWebview } from "./testing-resolve";

describe("resolveTestingWebview", () => {
	test("a surface-only label resolves through surfaces", () => {
		const web = (_label?: string) => {
			throw new CrustError(
				"bad-request",
				'crust: there is no open window "tab-1"; open windows: ["main"]',
			);
		};
		const surfaces = (label: string) => (label === "tab-1" ? 42 : undefined);
		expect(resolveTestingWebview(web, surfaces, "tab-1")).toBe(42);
	});

	test("a window label keeps resolving through web", () => {
		const web = (_label?: string) => 7;
		const surfaces = (_label: string) => 99;
		expect(resolveTestingWebview(web, surfaces, "main")).toBe(7);
	});

	test("a label naming neither throws unknown-window listing the windows", () => {
		const web = (_label?: string) => {
			throw new CrustError(
				"bad-request",
				'crust: there is no open window "nope"; open windows: ["main"]',
			);
		};
		const surfaces = (_label: string) => undefined;
		let thrown: unknown;
		try {
			resolveTestingWebview(web, surfaces, "nope");
		} catch (error) {
			thrown = error;
		}
		expect((thrown as { code?: string })?.code).toBe("unknown-window");
		expect((thrown as Error)?.message).toContain('open windows: ["main"]');
	});
});
