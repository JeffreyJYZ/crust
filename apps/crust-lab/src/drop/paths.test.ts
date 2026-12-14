import { describe, expect, test } from "bun:test";
import { escapeReason } from "./paths";

describe("escapeReason", () => {
	test("leading slash", () => expect(escapeReason("/etc/passwd")).toBe("leading slash"));
	test("backslash", () => expect(escapeReason("a\\b")).toBe("backslash"));
	test("drive prefix", () => expect(escapeReason("C:foo")).toBe("windows drive prefix"));
	test("..", () => expect(escapeReason("a/../b")).toBe(".."));
	test("safe", () => expect(escapeReason("src/index.ts")).toBeNull());
});