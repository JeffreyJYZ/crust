/**
 * The serve-mode pin for the hand-run network proof. `network-probe.ts` is not a test (it needs a
 * live WebKit and is run by hand), so its `Bun.serve` mode is proven here from source: Bun 1.5
 * defaults a serve to production when NODE_ENV is unset, and the probe ran development mode on
 * every Bun before that.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const SOURCE = readFileSync(join(import.meta.dir, "network-probe.ts"), "utf8");

describe("the network probe's serve mode", () => {
	test("pins development mode inside its Bun.serve call, the pre-1.5 default", () => {
		expect(SOURCE).toMatch(/Bun\.serve\(\{[\s\S]*?development: true/);
	});
});
