/**
 * `testing.scroll`'s wheel form: dispatch at a point, the refusals that name the keys, split from
 * `testing-scroll.test.ts` and `testing-scroll-args.test.ts` so each file stays inside the line cap.
 * The fake runs the plugin's real script, so the events recorded here are the ones the shipped code
 * dispatches; every answer carries `fake: true`.
 */

import { describe, expect, test } from "bun:test";

import { createTestingPlugin } from "./testing";
import { testPage } from "./testing-fixture";
import { DEFAULT_WHEEL_STEPS } from "./testing-scroll-types";
import type { TestingAdapter } from "./testing-types";

/** Run one command and hand back both its answer and the source that was evaluated. */
async function withScript<T>(
	adapter: TestingAdapter,
	run: (plugin: ReturnType<typeof createTestingPlugin>) => Promise<T>,
): Promise<{ answer: T; source: string }> {
	let source = "";
	const recorder: TestingAdapter = {
		...adapter,
		async evaluate(label: string | undefined, text: string): Promise<unknown> {
			source = text;
			return adapter.evaluate(label, text);
		},
	};
	const answer = await run(createTestingPlugin(recorder));
	return { answer, source };
}

describe("testing.scroll wheel", () => {
	test("a wheel at a point dispatches at the element under it, with both deltas", async () => {
		const fake = testPage();
		const seen: {
			deltaX: number;
			deltaY: number;
			clientX: number;
			clientY: number;
		}[] = [];
		fake.box.addEventListener("wheel", (event) => {
			const wheel = event as unknown as (typeof seen)[number];
			seen.push({
				deltaX: wheel.deltaX,
				deltaY: wheel.deltaY,
				clientX: wheel.clientX,
				clientY: wheel.clientY,
			});
		});
		const { answer, source } = await withScript(fake.adapter, (plugin) =>
			plugin.commands.scroll({
				at: { x: 20, y: 120 },
				deltaX: 5,
				deltaY: -120,
				steps: 1,
			}),
		);
		expect(answer).toEqual({ ok: true, x: 0, y: 0, fake: true });
		expect(seen).toEqual([{ deltaX: 5, deltaY: -120, clientX: 20, clientY: 120 }]);
		expect(source).toContain("elementFromPoint(20, 120)");
		expect(source).toContain('"wheel"');
	});

	test("`steps` produces that many wheel events, each carrying the deltas", async () => {
		const fake = testPage();
		const seen: number[] = [];
		fake.box.addEventListener("wheel", (event) => {
			seen.push((event as unknown as { deltaY: number }).deltaY);
		});
		const answer = await createTestingPlugin(fake.adapter).commands.scroll({
			at: { x: 20, y: 120 },
			deltaY: 50,
			steps: 4,
		});
		expect(answer).toEqual({ ok: true, x: 0, y: 0, fake: true });
		expect(seen).toEqual([50, 50, 50, 50]);
	});

	test("a wheel with no `steps` uses the small default, not one jump", async () => {
		const fake = testPage();
		let count = 0;
		fake.box.addEventListener("wheel", () => {
			count += 1;
		});
		await createTestingPlugin(fake.adapter).commands.scroll({
			at: { x: 20, y: 120 },
			deltaY: 10,
		});
		expect(count).toBe(DEFAULT_WHEEL_STEPS);
		expect(DEFAULT_WHEEL_STEPS).toBeGreaterThan(1);
	});

	test("a wheel point outside the viewport is refused by name", async () => {
		const fake = testPage();
		const answer = await createTestingPlugin(fake.adapter).commands.scroll({
			at: { x: -5, y: 120 },
			deltaY: 10,
		});
		expect(answer).toEqual({
			ok: false,
			code: "bad-request",
			message: "wheel point -5,120 is outside the viewport",
			fake: true,
		});
	});
});
