/**
 * `testing.scroll`'s wheel arguments: every refusal names the key that was wrong, and none reaches
 * a page. Split from `testing-scroll-wheel.test.ts` so each file stays inside the line cap.
 */

import { describe, expect, test } from "bun:test";

import { createTestingPlugin } from "./testing";
import { testPage } from "./testing-fixture";

describe("testing.scroll wheel arguments", () => {
	const fake = testPage();
	const plugin = (): ReturnType<typeof createTestingPlugin> => createTestingPlugin(fake.adapter);

	test("an element form and a point form together are refused, naming both", async () => {
		await expect(
			plugin().commands.scroll({
				selector: "#box",
				at: { x: 1, y: 2 },
				deltaY: 10,
			}),
		).rejects.toMatchObject({
			code: "bad-request",
			message:
				'crust: testing.scroll: give exactly one of "by", "to", "selector", "at", got "selector", "at"',
		});
	});

	test("wheel keys without `at` are refused by name, never dropped", async () => {
		await expect(
			plugin().commands.scroll({ deltaY: 10 } as unknown as {
				by: { y: number };
			}),
		).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "deltaY" is only valid with "at"',
		});
		await expect(plugin().commands.scroll({ by: { y: 1 }, steps: 2 })).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "steps" is only valid with "at"',
		});
	});

	test("a wheel with no delta is refused, naming the two delta keys", async () => {
		await expect(plugin().commands.scroll({ at: { x: 1, y: 2 } })).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: give at least one of "deltaX", "deltaY" with "at"',
		});
	});

	test("an `at` missing an axis, with an unknown key, or non-finite is refused", async () => {
		await expect(
			plugin().commands.scroll({
				at: { x: 1 } as { x: number; y: number },
				deltaY: 1,
			}),
		).rejects.toMatchObject({
			code: "bad-request",
			message: 'crust: testing.scroll: "at" needs both x and y, got {"x":1}',
		});
		await expect(
			plugin().commands.scroll({
				at: { x: 1, y: 2, z: 3 } as unknown as { x: number; y: number },
				deltaY: 1,
			}),
		).rejects.toMatchObject({
			message: 'crust: testing.scroll: "at" has no key "z", only x and y',
		});
		await expect(
			plugin().commands.scroll({
				at: { x: Number.NaN, y: 2 },
				deltaY: 1,
			}),
		).rejects.toMatchObject({
			message: 'crust: testing.scroll: "at.x" must be a finite number, got null',
		});
		await expect(
			plugin().commands.scroll({
				at: { x: 1, y: 2 },
				deltaY: Number.POSITIVE_INFINITY,
			}),
		).rejects.toMatchObject({
			message: 'crust: testing.scroll: "deltaY" must be a finite number, got null',
		});
	});

	test("a `steps` that is not a positive integer is refused by value", async () => {
		for (const steps of [0, -1, 2.5]) {
			await expect(
				plugin().commands.scroll({
					at: { x: 1, y: 2 },
					deltaY: 1,
					steps,
				}),
			).rejects.toMatchObject({
				code: "bad-request",
				message: `crust: testing.scroll: "steps" must be a positive integer, got ${JSON.stringify(steps)}`,
			});
		}
	});
});
