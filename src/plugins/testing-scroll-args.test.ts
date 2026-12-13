/**
 * `testing.scroll`'s argument checks: every refusal names the key that was wrong, and none of them
 * reaches a page. Kept apart from `testing-scroll.test.ts` so each file stays inside the line cap.
 */

import { describe, expect, test } from "bun:test";

import { createTestingPlugin } from "./testing";
import { testPage } from "./testing-fixture";

describe("testing.scroll arguments", () => {
	const fake = testPage();
	const plugin = (): ReturnType<typeof createTestingPlugin> => createTestingPlugin(fake.adapter);

	test("no mode is refused, naming all three keys", async () => {
		await expect(
			plugin().commands.scroll({} as unknown as { label?: string }),
		).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: give exactly one of "by", "to", "selector", "at"',
		});
	});

	test("two modes are refused, naming the two that were given", async () => {
		await expect(plugin().commands.scroll({ by: { y: 1 }, to: "top" })).rejects.toMatchObject({
			code: "bad-request",
			message:
				'crust: testing.scroll: give exactly one of "by", "to", "selector", "at", got "by", "to"',
		});
		await expect(
			plugin().commands.scroll({ to: "top", selector: "#go" }),
		).rejects.toMatchObject({
			code: "bad-request",
			message:
				'crust: testing.scroll: give exactly one of "by", "to", "selector", "at", got "to", "selector"',
		});
	});

	test("a non-finite delta is refused, naming the field", async () => {
		for (const y of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
			await expect(plugin().commands.scroll({ by: { y } })).rejects.toMatchObject({
				code: "bad-request",
				message: `crust: testing.scroll: "by.y" must be a finite number, got ${JSON.stringify(y)}`,
			});
		}
	});

	test("a `by` with no axis, an unknown axis and a non-number are each refused", async () => {
		await expect(plugin().commands.scroll({ by: {} })).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "by" needs x and/or y',
		});
		await expect(
			plugin().commands.scroll({ by: { z: 1 } as { x?: number } }),
		).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "by" has no key "z", only x and y',
		});
		await expect(
			plugin().commands.scroll({
				by: { y: "10" } as unknown as { y?: number },
			}),
		).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "by.y" must be a finite number, got "10"',
		});
	});

	test("a `by` that is not an object is refused", async () => {
		await expect(
			plugin().commands.scroll({ by: 5 as unknown as { y?: number } }),
		).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "by" must be an object with x and/or y, got 5',
		});
	});

	test("a `to` other than top or bottom is refused by value", async () => {
		await expect(plugin().commands.scroll({ to: "middle" as "top" })).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "to" must be "top" or "bottom", got "middle"',
		});
	});

	test("an empty or non-string selector is refused", async () => {
		await expect(plugin().commands.scroll({ selector: "" })).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "selector" must be a non-empty string, got ""',
		});
		await expect(
			plugin().commands.scroll({ selector: 7 as unknown as string }),
		).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "selector" must be a non-empty string, got 7',
		});
	});

	test("an unknown key is refused by name, never ignored", async () => {
		await expect(
			plugin().commands.scroll({ by: { y: 1 }, amount: 5 } as unknown as {
				by: { y: number };
			}),
		).rejects.toMatchObject({
			code: "bad-request",
			message:
				'crust: testing.scroll: no key "amount", only label, by, to, selector, at, deltaX, deltaY and steps',
		});
	});

	test("an empty label is refused, the same rule the other commands read", async () => {
		await expect(plugin().commands.scroll({ by: { y: 1 }, label: "" })).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "label" must be a non-empty string when given, got ""',
		});
	});
});
