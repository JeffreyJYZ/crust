/**
 * The serve-mode pin for the live proof's harness. `startLivePage` boots a real `WKWebView`, so
 * its `Bun.serve` mode is proven here from source: Bun 1.5 defaults a serve to production when
 * NODE_ENV is unset, and the harness ran development mode on every Bun before that. The live
 * suite asserts the same pin at runtime through `LivePage.server`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const SOURCE = readFileSync(join(import.meta.dir, "testing-live-harness.ts"), "utf8");

describe("the live harness's serve mode", () => {
	test("pins development mode inside its Bun.serve call, the pre-1.5 default", () => {
		expect(SOURCE).toMatch(/Bun\.serve\(\{[\s\S]*?development: true/);
	});
});
