/**
 * The `testing` gate, both halves, through the real registry. `CRUST_TEST=1` puts the namespace in
 * the core set and `click` reaches a page; without it the name is absent, so the bridge answers
 * `unknown-plugin` before any handler is asked — the same refusal a misspelt namespace gets.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { corePluginsFor, testingEnabled } from "./core";
import { PluginRegistry } from "./registry";
import { createTestingPlugin, setTestingAdapter } from "./testing";
import { FakeDocument, FakeElement, fakeAdapter } from "./testing-fake";
import type { TestingAdapter } from "./testing-types";

const ctx = { emit: () => {} };

afterEach(() => {
	setTestingAdapter(undefined);
});

function registryFor(env: { CRUST_TEST?: string }) {
	return new PluginRegistry().register(...corePluginsFor(env));
}

describe("the CRUST_TEST gate", () => {
	test("reads one exact value, so a half-set variable is not a test run", () => {
		expect(testingEnabled({ CRUST_TEST: "1" })).toBe(true);
		expect(testingEnabled({ CRUST_TEST: "0" })).toBe(false);
		expect(testingEnabled({ CRUST_TEST: "true" })).toBe(false);
		expect(testingEnabled({})).toBe(false);
	});

	test("with the flag set the namespace is registered and click reaches the page", async () => {
		const fake = fakeAdapter(new FakeDocument());
		const button = new FakeElement("button", { id: "go" });
		fake.document.body.append(button);
		setTestingAdapter(fake.adapter);
		const registry = registryFor({ CRUST_TEST: "1" });
		expect(registry.has("testing")).toBe(true);
		const answer = await registry.invoke("testing", "click", { selector: "#go" }, ctx);
		expect(answer).toEqual({
			ok: true,
			clicked: true,
			verified: true,
			fake: true,
		});
		expect(button.clicks).toBe(1);
	});

	test("without the flag the namespace is absent and the invoke is `unknown-plugin`", async () => {
		const registry = registryFor({});
		expect(registry.has("testing")).toBe(false);
		expect(registry.names()).not.toContain("testing");
		const refused = registry.invoke("testing", "click", { selector: "#go" }, ctx);
		await expect(refused).rejects.toMatchObject({
			code: "unknown-plugin",
			message: 'no plugin named "testing"',
		});
	});

	test("hold inherits the same gate: reachable with the flag, absent without it", async () => {
		const withFlag = registryFor({ CRUST_TEST: "1" });
		expect(withFlag.commandsOf("testing")).toContain("hold");
		expect(withFlag.commandsOf("testing")).toContain("release");
		// No adapter installed here: the command is reached and refuses by name, not `unknown-command`.
		await expect(
			withFlag.invoke("testing", "hold", { label: "main" }, ctx),
		).rejects.toMatchObject({
			code: "not-implemented",
		});
		const without = registryFor({});
		await expect(
			without.invoke("testing", "hold", { label: "main" }, ctx),
		).rejects.toMatchObject({
			code: "unknown-plugin",
		});
		await expect(
			without.invoke("testing", "release", { label: "main" }, ctx),
		).rejects.toMatchObject({ code: "unknown-plugin" });
	});
});

/** Argument checks run before any native seam, so a bad caller never reaches a private send. */
describe("testing.hold arguments", () => {
	const plain: TestingAdapter = { evaluate: async () => "" };

	test("ttlMs is never clamped: 0, negative, fractional, NaN and over the ceiling are refused", async () => {
		for (const ttlMs of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 600_001]) {
			await expect(
				createTestingPlugin(plain).commands.hold({
					label: "main",
					ttlMs,
				}),
			).rejects.toMatchObject({
				code: "bad-request",
				message: `crust: testing.hold: "ttlMs" must be an integer in 1..600000, got ${JSON.stringify(ttlMs)}`,
			});
		}
	});

	test("label is required and non-empty on both commands", async () => {
		await expect(createTestingPlugin(plain).commands.hold({ label: "" })).rejects.toMatchObject(
			{
				code: "bad-request",
				message:
					'crust: testing.hold: "label" must be a non-empty string when given, got ""',
			},
		);
		await expect(
			createTestingPlugin(plain).commands.release({ label: "" }),
		).rejects.toMatchObject({
			code: "bad-request",
			message:
				'crust: testing.release: "label" must be a non-empty string when given, got ""',
		});
	});

	test("an adapter without the pair is not-implemented, naming the pair", async () => {
		const plugin = createTestingPlugin(plain);
		expect(await plugin.commands.hold({ label: "main" })).toMatchObject({
			ok: false,
			code: "not-implemented",
			requires: "testing.hold / testing.release: occlusionOwner + primeOwner",
		});
		expect(await plugin.commands.release({ label: "main" })).toMatchObject({
			ok: false,
			code: "not-implemented",
		});
	});
});
